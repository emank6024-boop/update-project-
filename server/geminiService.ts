import { GoogleGenAI } from '@google/genai';
import { Response } from 'express';
import { getGeminiApiKey, getGeminiKeySource } from './env.js';

// Cached Gemini clients bound to the active API key
let geminiClient: GoogleGenAI | null = null;
let geminiClientKey = '';
let ttsGeminiClient: GoogleGenAI | null = null;
let ttsGeminiClientKey = '';

export function getGemini(): GoogleGenAI | null {
  const key = getGeminiApiKey();
  if (!key) {
    return null;
  }
  if (!geminiClient || geminiClientKey !== key) {
    geminiClientKey = key;
    geminiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return geminiClient;
}

export function getTtsGemini(): GoogleGenAI | null {
  const key = getGeminiApiKey();
  if (!key) {
    return null;
  }
  if (!ttsGeminiClient || ttsGeminiClientKey !== key) {
    ttsGeminiClientKey = key;
    ttsGeminiClient = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return ttsGeminiClient;
}

// Helper to prevent hanging API calls
export function callGeminiWithTimeout<T>(promise: Promise<T>, timeoutMs = 15000): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeoutPromise = new Promise<T>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Gemini call timed out after ${timeoutMs}ms`)), timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timer);
  });
}

// In-memory High-Performance Server Cache with LRU eviction and TTL
export class ServerLRUCache<T> {
  private cache = new Map<string, { value: T; expiry: number }>();
  constructor(private maxEntries = 500, private defaultTtlMs = 60 * 60 * 1000) {}

  get(key: string): T | undefined {
    const item = this.cache.get(key);
    if (!item) return undefined;
    if (Date.now() > item.expiry) {
      this.cache.delete(key);
      return undefined;
    }
    this.cache.delete(key);
    this.cache.set(key, item);
    return item.value;
  }

  set(key: string, value: T, ttlMs = this.defaultTtlMs): void {
    if (this.cache.size >= this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }
    this.cache.set(key, { value, expiry: Date.now() + ttlMs });
  }
}

export const sharedAiCache = new ServerLRUCache<string>(500, 30 * 60 * 1000);

// In-flight request deduplication map to prevent duplicate concurrent API calls
const inFlightRequests = new Map<string, Promise<any>>();

export async function deduplicateRequest<T>(key: string, factory: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(key);
  if (existing) {
    return existing as Promise<T>;
  }
  const promise = factory().finally(() => {
    inFlightRequests.delete(key);
  });
  inFlightRequests.set(key, promise);
  return promise;
}

// Active, supported Gemini models
export const CANDIDATE_GEMINI_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
];

let preferredWorkingModel: string | null = 'gemini-4-hydrogen';

// Track rate-limited models (429 / RESOURCE_EXHAUSTED) so we skip them during cooldown
const rateLimitedModels = new Map<string, number>();

export function markModelRateLimited(modelName: string, cooldownMs = 15 * 60 * 1000): void {
  rateLimitedModels.set(modelName, Date.now() + cooldownMs);
  if (preferredWorkingModel === modelName) {
    const nextAvailable = CANDIDATE_GEMINI_MODELS.find((m) => !isModelRateLimited(m));
    preferredWorkingModel = nextAvailable || CANDIDATE_GEMINI_MODELS[0];
  }
}

export function isModelRateLimited(modelName: string): boolean {
  const expiry = rateLimitedModels.get(modelName);
  if (!expiry) return false;
  if (Date.now() > expiry) {
    rateLimitedModels.delete(modelName);
    return false;
  }
  return true;
}

export function getOrderedCandidateModels(): string[] {
  const baseOrder = preferredWorkingModel
    ? [
        preferredWorkingModel,
        ...CANDIDATE_GEMINI_MODELS.filter((m) => m !== preferredWorkingModel),
      ]
    : [...CANDIDATE_GEMINI_MODELS];

  const available = baseOrder.filter((m) => !isModelRateLimited(m));
  const limited = baseOrder.filter((m) => isModelRateLimited(m));
  return [...available, ...limited];
}

export function markWorkingModel(modelName: string): void {
  rateLimitedModels.delete(modelName);
  preferredWorkingModel = modelName;
}

export function getGeminiStatusSnapshot() {
  const activeModels = getOrderedCandidateModels();
  const coolingDown = CANDIDATE_GEMINI_MODELS.filter((m) => isModelRateLimited(m));
  return {
    hasGeminiKey: Boolean(getGeminiApiKey()),
    keySource: getGeminiKeySource(),
    candidateModels: [...CANDIDATE_GEMINI_MODELS],
    preferredModel: preferredWorkingModel,
    orderedModels: activeModels,
    rateLimitedModels: coolingDown,
  };
}

/**
 * Normalizes model generation configuration:
 * Strips deprecated sampling parameters (temperature, topP, topK, candidateCount)
 * for Gemini 4 series models to avoid unsupported parameter errors.
 */
export function getFastModelConfig(
  modelName: string,
  baseConfig: Record<string, any> = {}
): Record<string, any> {
  const cleaned = { ...baseConfig };
  if (modelName.startsWith('gemini-4-')) {
    delete cleaned.temperature;
    delete cleaned.topP;
    delete cleaned.topK;
    delete cleaned.candidateCount;
  }
  return cleaned;
}

export function isQuotaExhaustedError(err: any): boolean {
  if (!err) return false;
  if (err.status === 429) return true;
  const msg = typeof err.message === 'string' ? err.message : JSON.stringify(err);
  return (
    msg.includes('429') ||
    msg.toLowerCase().includes('quota') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.toLowerCase().includes('rate limit')
  );
}

export function isAuthOrKeyError(err: any): boolean {
  if (!err) return false;
  if (err.status === 401 || err.status === 403) return true;
  const msg = typeof err.message === 'string' ? err.message : JSON.stringify(err);
  return (
    msg.includes('API_KEY_INVALID') ||
    msg.includes('API key not valid') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('UNAUTHENTICATED') ||
    (msg.includes('400') && msg.toLowerCase().includes('api key'))
  );
}

export interface ClassifiedGeminiError {
  status: number;
  code: string;
  message: string;
}

export function classifyGeminiError(err: any, actionContext = 'AI request'): ClassifiedGeminiError {
  if (!getGeminiApiKey()) {
    return {
      status: 503,
      code: 'AI_UNAVAILABLE',
      message:
        'Gemini API key is not configured on the server. Please set GEMINI_API_KEY in Settings > Secrets.',
    };
  }

  const rawMsg =
    typeof err?.message === 'string'
      ? err.message
      : typeof err === 'string'
      ? err
      : 'Unknown Gemini API error';
  const lower = rawMsg.toLowerCase();

  if (isAuthOrKeyError(err)) {
    return {
      status: err?.status === 403 ? 403 : 401,
      code: rawMsg.includes('PERMISSION_DENIED') ? 'PERMISSION_DENIED' : 'API_KEY_INVALID',
      message:
        'The configured Gemini API key was rejected or lacks permission. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }

  if (isQuotaExhaustedError(err)) {
    return {
      status: 429,
      code: 'QUOTA_EXHAUSTED',
      message:
        'Gemini API rate limit or quota exceeded. Please wait a moment and retry, or check your quota in Settings > Secrets.',
    };
  }

  if (
    err?.status === 404 ||
    rawMsg.includes('NOT_FOUND') ||
    lower.includes('is not found') ||
    lower.includes('not supported for generatecontent')
  ) {
    return {
      status: 502,
      code: 'UNSUPPORTED_MODEL',
      message: `The requested Gemini model is unavailable or unsupported (${rawMsg.slice(0, 160)}).`,
    };
  }

  if (
    err?.status === 504 ||
    lower.includes('timed out') ||
    lower.includes('etimedout') ||
    err?.name === 'AbortError'
  ) {
    return {
      status: 504,
      code: 'AI_TIMEOUT',
      message: `${actionContext} timed out waiting for Gemini. Please try again.`,
    };
  }

  if (
    lower.includes('enotfound') ||
    lower.includes('econnrefused') ||
    lower.includes('econnreset') ||
    lower.includes('fetch failed') ||
    lower.includes('network')
  ) {
    return {
      status: 502,
      code: 'NETWORK_ERROR',
      message: 'Unable to reach the Gemini API due to a network connectivity issue. Please retry.',
    };
  }

  return {
    status: 502,
    code: 'GEMINI_API_ERROR',
    message: `${actionContext} failed: ${rawMsg.slice(0, 220)}`,
  };
}

export function sendGeminiError(
  res: Response,
  err: any,
  actionContext = 'AI request'
): Response {
  const classified = classifyGeminiError(err, actionContext);
  return res.status(classified.status).json({
    error: classified.code,
    code: classified.code,
    message: classified.message,
  });
}

export function safeParseJsonResponse<T = any>(rawText: string | undefined): T {
  const text = (rawText || '').trim();
  if (!text) {
    throw new Error('Gemini returned an empty JSON response.');
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    // Strip optional markdown code fences ```json ... ```
    const unfenced = text
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    try {
      return JSON.parse(unfenced) as T;
    } catch {
      const match = unfenced.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
      if (match) {
        return JSON.parse(match[0]) as T;
      }
      throw new Error('Gemini returned malformed JSON.');
    }
  }
}

// Resilient candidate model execution that remembers the fastest working model and skips rate-limited models
export async function callWithCandidateModels<T>(
  actionName: string,
  operation: (modelName: string) => Promise<T>,
  timeoutMs = 14000
): Promise<T> {
  let lastError: any = null;
  const models = getOrderedCandidateModels();

  for (const modelName of models) {
    try {
      const result = await callGeminiWithTimeout(operation(modelName), timeoutMs);
      if (result) {
        markWorkingModel(modelName);
        return result;
      }
    } catch (err: any) {
      lastError = err;
      if (isAuthOrKeyError(err)) {
        // Invalid API key or permission error won't succeed on fallback models
        throw err;
      }
      if (isQuotaExhaustedError(err)) {
        markModelRateLimited(modelName);
      }
    }
  }

  throw lastError || new Error(`All candidate models failed for ${actionName}`);
}

export async function probeGeminiConnectivity(): Promise<{
  ok: boolean;
  hasGeminiKey: boolean;
  keySource: string;
  model?: string;
  latencyMs?: number;
  responsePreview?: string;
  errorCode?: string;
  message: string;
}> {
  const snapshot = getGeminiStatusSnapshot();
  const ai = getGemini();
  if (!ai) {
    return {
      ok: false,
      hasGeminiKey: false,
      keySource: snapshot.keySource,
      errorCode: 'AI_UNAVAILABLE',
      message: 'GEMINI_API_KEY is not configured on the server.',
    };
  }

  const startedAt = Date.now();
  try {
    let usedModel = snapshot.orderedModels[0] || CANDIDATE_GEMINI_MODELS[0];
    const response = await callWithCandidateModels(
      'AI Connectivity Probe',
      (modelName) => {
        usedModel = modelName;
        return ai.models.generateContent({
          model: modelName,
          contents: 'Reply with exactly: OK',
        });
      },
      12000
    );
    const text = (response.text || '').trim();
    return {
      ok: Boolean(text),
      hasGeminiKey: true,
      keySource: snapshot.keySource,
      model: usedModel,
      latencyMs: Date.now() - startedAt,
      responsePreview: text.slice(0, 80),
      message: text ? 'Gemini API connectivity verified.' : 'Gemini returned an empty response.',
    };
  } catch (err: any) {
    const classified = classifyGeminiError(err, 'Gemini connectivity probe');
    return {
      ok: false,
      hasGeminiKey: true,
      keySource: snapshot.keySource,
      latencyMs: Date.now() - startedAt,
      errorCode: classified.code,
      message: classified.message,
    };
  }
}
