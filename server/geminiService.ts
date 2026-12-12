import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { Response } from 'express';
import { getGeminiApiKey, getGeminiKeyDiagnostics, getGeminiKeySource } from './env.js';

// Cached Gemini clients bound to the active API key
let geminiClient: GoogleGenAI | null = null;
let geminiClientKey = '';
let ttsGeminiClient: GoogleGenAI | null = null;
let ttsGeminiClientKey = '';

const DEFAULT_TIMEOUT_ENV = Number(process.env.GEMINI_TIMEOUT_MS || 60000);
export const DEFAULT_GEMINI_TIMEOUT_MS =
  Number.isFinite(DEFAULT_TIMEOUT_ENV) && DEFAULT_TIMEOUT_ENV >= 60000
    ? DEFAULT_TIMEOUT_ENV
    : 60000;

export function resolveTimeoutMs(requestedMs?: number, enforceExact = false): number {
  if (enforceExact && typeof requestedMs === 'number' && requestedMs > 0) {
    return requestedMs;
  }
  if (typeof requestedMs === 'number' && requestedMs > DEFAULT_GEMINI_TIMEOUT_MS) {
    return requestedMs;
  }
  return DEFAULT_GEMINI_TIMEOUT_MS;
}

export function sanitizeProviderMessage(raw: string): string {
  return String(raw || '')
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, 'AIza***REDACTED***')
    .replace(/AQ\.[0-9A-Za-z_-]{10,}/g, 'AQ.***REDACTED***')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer ***REDACTED***')
    .trim();
}

export function logGeminiDiagnostic(
  stage: string,
  meta: Record<string, string | number | boolean | undefined>
): void {
  const safeFields = Object.entries(meta)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${typeof v === 'string' ? sanitizeProviderMessage(v) : v}`)
    .join(' ');
  console.info(`[Gemini] stage=${stage}${safeFields ? ' ' + safeFields : ''}`);
}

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

// Helper to prevent hanging API calls with AbortController support
export function callGeminiWithTimeout<T>(
  promiseOrFactory: Promise<T> | ((signal: AbortSignal) => Promise<T>),
  timeoutMs = DEFAULT_GEMINI_TIMEOUT_MS,
  externalSignal?: AbortSignal
): Promise<T> {
  const effectiveTimeout = resolveTimeoutMs(timeoutMs);
  const controller = new AbortController();
  let timer: NodeJS.Timeout;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const targetPromise =
    typeof promiseOrFactory === 'function'
      ? promiseOrFactory(controller.signal)
      : promiseOrFactory;

  const timeoutPromise = new Promise<T>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      const timeoutErr = new Error(`Gemini call timed out after ${effectiveTimeout}ms`) as Error & {
        status?: number;
        code?: string;
      };
      timeoutErr.status = 504;
      timeoutErr.code = 'AI_TIMEOUT';
      reject(timeoutErr);
    }, effectiveTimeout);
  });

  return Promise.race([targetPromise, timeoutPromise]).finally(() => {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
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

// Active, supported Gemini models per @google/genai model guidelines
export const CANDIDATE_GEMINI_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
];

let preferredWorkingModel: string | null = 'gemini-4-hydrogen';

// Track rate-limited models (429 / RESOURCE_EXHAUSTED) so we skip them during cooldown
const rateLimitedModels = new Map<string, number>();

export function markModelRateLimited(modelName: string, cooldownMs = 5 * 60 * 1000): void {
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
  const keyDiag = getGeminiKeyDiagnostics();
  return {
    hasGeminiKey: keyDiag.detected,
    keySource: keyDiag.source,
    keyDiagnostics: keyDiag,
    candidateModels: [...CANDIDATE_GEMINI_MODELS],
    preferredModel: preferredWorkingModel,
    orderedModels: activeModels,
    rateLimitedModels: coolingDown,
    timeoutMs: DEFAULT_GEMINI_TIMEOUT_MS,
  };
}

/**
 * Normalizes model generation configuration:
 * - Strips deprecated sampling parameters (temperature, topP, topK, candidateCount)
 *   for Gemini 4 series models to avoid unsupported parameter errors.
 * - Uses ThinkingLevel.LOW by default on Gemini 4 models for low-latency text
 *   unless thinkingConfig is already explicitly supplied.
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
    if (!cleaned.thinkingConfig) {
      cleaned.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
    }
  }
  return cleaned;
}

export interface ExtractedGeminiResponse {
  text: string;
  candidateCount: number;
  finishReason?: string;
  promptBlockReason?: string;
  thoughtPartCount: number;
  answerPartCount: number;
}

const SAFETY_FINISH_REASONS = new Set([
  'SAFETY',
  'PROHIBITED_CONTENT',
  'BLOCKLIST',
  'SPII',
  'IMAGE_SAFETY',
  'RECITATION',
]);

export function extractGeminiResponseMetadata(response: any): ExtractedGeminiResponse {
  let sdkText = '';
  try {
    sdkText = typeof response?.text === 'string' ? response.text : '';
  } catch {
    sdkText = '';
  }

  const candidates = Array.isArray(response?.candidates) ? response.candidates : [];
  const firstCandidate = candidates[0];
  const finishReason: string | undefined = firstCandidate?.finishReason || undefined;
  const promptBlockReason: string | undefined =
    response?.promptFeedback?.blockReason || undefined;

  const parts = Array.isArray(firstCandidate?.content?.parts)
    ? firstCandidate.content.parts
    : [];

  let thoughtPartCount = 0;
  let answerPartCount = 0;
  const partTexts: string[] = [];

  for (const part of parts) {
    if (!part || typeof part !== 'object') continue;
    if (part.thought === true) {
      thoughtPartCount++;
      continue;
    }
    if (typeof part.text === 'string' && part.text.length > 0) {
      answerPartCount++;
      partTexts.push(part.text);
    }
  }

  const joinedParts = partTexts.join('');
  const finalText = (sdkText || joinedParts || '').trim();

  return {
    text: finalText,
    candidateCount: candidates.length,
    finishReason,
    promptBlockReason,
    thoughtPartCount,
    answerPartCount,
  };
}

export function extractStreamChunk(chunk: any): {
  text: string;
  candidateCount: number;
  finishReason?: string;
  promptBlockReason?: string;
} {
  let sdkText = '';
  try {
    sdkText = typeof chunk?.text === 'string' ? chunk.text : '';
  } catch {
    sdkText = '';
  }

  const candidates = Array.isArray(chunk?.candidates) ? chunk.candidates : [];
  const first = candidates[0];
  const finishReason: string | undefined = first?.finishReason || undefined;
  const promptBlockReason: string | undefined = chunk?.promptFeedback?.blockReason || undefined;

  if (!sdkText && Array.isArray(first?.content?.parts)) {
    sdkText = first.content.parts
      .filter((p: any) => p && p.thought !== true && typeof p.text === 'string')
      .map((p: any) => p.text)
      .join('');
  }

  return {
    text: sdkText,
    candidateCount: candidates.length,
    finishReason,
    promptBlockReason,
  };
}

export function buildEmptyResponseError(
  meta: {
    candidateCount?: number;
    finishReason?: string;
    promptBlockReason?: string;
    thoughtPartCount?: number;
  },
  actionContext = 'AI request',
  modelName = 'unknown'
): Error & { status: number; code: string; metadata?: Record<string, any> } {
  const { candidateCount = 0, finishReason, promptBlockReason, thoughtPartCount = 0 } = meta;

  if (promptBlockReason || (finishReason && SAFETY_FINISH_REASONS.has(finishReason))) {
    const reason = promptBlockReason || finishReason || 'SAFETY';
    const err = new Error(
      `Gemini blocked or safety-filtered the response (reason: ${reason}).`
    ) as Error & { status: number; code: string; metadata?: Record<string, any> };
    err.status = 422;
    err.code = 'SAFETY_FILTERED';
    err.metadata = { modelName, candidateCount, finishReason, promptBlockReason };
    return err;
  }

  if (finishReason === 'MAX_TOKENS') {
    const err = new Error(
      `${actionContext} reached the model token limit before generating visible output (finishReason: MAX_TOKENS).`
    ) as Error & { status: number; code: string; metadata?: Record<string, any> };
    err.status = 502;
    err.code = 'MAX_TOKENS_EMPTY';
    err.metadata = { modelName, candidateCount, finishReason, thoughtPartCount };
    return err;
  }

  const detail = [
    `model=${modelName}`,
    `candidates=${candidateCount}`,
    finishReason ? `finishReason=${finishReason}` : '',
    thoughtPartCount > 0 ? `thoughtOnlyParts=${thoughtPartCount}` : '',
  ]
    .filter(Boolean)
    .join(', ');

  const err = new Error(
    `Gemini returned an empty response (${detail}).`
  ) as Error & { status: number; code: string; metadata?: Record<string, any> };
  err.status = 502;
  err.code = 'EMPTY_PROVIDER_RESPONSE';
  err.metadata = { modelName, candidateCount, finishReason, promptBlockReason, thoughtPartCount };
  return err;
}

export function extractGeminiTextOrThrow(
  response: any,
  actionContext = 'AI request',
  modelName = preferredWorkingModel || CANDIDATE_GEMINI_MODELS[0]
): string {
  const meta = extractGeminiResponseMetadata(response);
  logGeminiDiagnostic('response_received', {
    action: actionContext,
    model: modelName,
    candidateCount: meta.candidateCount,
    finishReason: meta.finishReason || 'none',
    promptBlockReason: meta.promptBlockReason || 'none',
    thoughtPartCount: meta.thoughtPartCount,
    extractedLength: meta.text.length,
    status: meta.text ? 'ok' : 'empty',
  });

  if (!meta.text) {
    throw buildEmptyResponseError(meta, actionContext, modelName);
  }
  return meta.text;
}

function getErrStatus(err: any): number | undefined {
  const raw = err?.status ?? err?.statusCode ?? err?.cause?.status;
  return typeof raw === 'number' ? raw : undefined;
}

export function isQuotaExhaustedError(err: any): boolean {
  if (!err) return false;
  if (getErrStatus(err) === 429) return true;
  const msg = typeof err.message === 'string' ? err.message : JSON.stringify(err);
  return (
    msg.includes('429') ||
    msg.toLowerCase().includes('quota') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.toLowerCase().includes('rate limit')
  );
}

export function isServiceOverloadError(err: any): boolean {
  if (!err) return false;
  const st = getErrStatus(err);
  if (st === 503) return true;
  const msg = typeof err.message === 'string' ? err.message : JSON.stringify(err);
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.toLowerCase().includes('overloaded') ||
    msg.toLowerCase().includes('service unavailable')
  );
}

export function isAuthOrKeyError(err: any): boolean {
  if (!err) return false;
  const st = getErrStatus(err);
  if (st === 401 || st === 403) return true;
  const msg = typeof err.message === 'string' ? err.message : JSON.stringify(err);
  return (
    msg.includes('API_KEY_INVALID') ||
    msg.includes('API key not valid') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('UNAUTHENTICATED') ||
    (msg.includes('400') && msg.toLowerCase().includes('api key'))
  );
}

export function isUnsupportedModelError(err: any): boolean {
  if (!err) return false;
  if (getErrStatus(err) === 404) return true;
  const msg = typeof err.message === 'string' ? err.message : JSON.stringify(err);
  const lower = msg.toLowerCase();
  return (
    msg.includes('NOT_FOUND') ||
    lower.includes('is not found') ||
    lower.includes('not supported for generatecontent')
  );
}

export function isTransientRetryableError(err: any): boolean {
  if (!err || isAuthOrKeyError(err) || isUnsupportedModelError(err)) return false;
  if (err?.code === 'SAFETY_FILTERED') return false;
  if (err?.name === 'AbortError' || err?.code === 'AI_TIMEOUT') return false;
  if (isQuotaExhaustedError(err) || isServiceOverloadError(err)) return true;
  const st = getErrStatus(err);
  if (st === 500 || st === 502) return true;
  const msg = String(err?.message || '').toLowerCase();
  return (
    msg.includes('econnreset') ||
    msg.includes('internal error') ||
    msg.includes('temporarily unavailable')
  );
}

export interface ClassifiedGeminiError {
  status: number;
  providerStatus?: number;
  code: string;
  failureCategory:
    | 'MISSING_ENV_VAR'
    | 'MALFORMED_API_KEY'
    | 'API_KEY_INVALID'
    | 'PERMISSION_DENIED'
    | 'UNSUPPORTED_MODEL'
    | 'QUOTA_EXHAUSTED'
    | 'SERVICE_OVERLOAD'
    | 'SAFETY_FILTERED'
    | 'EMPTY_PROVIDER_RESPONSE'
    | 'AI_TIMEOUT'
    | 'NETWORK_ERROR'
    | 'GEMINI_API_ERROR';
  message: string;
  sanitizedProviderMessage: string;
  metadata?: Record<string, any>;
}

export function classifyGeminiError(err: any, actionContext = 'AI request'): ClassifiedGeminiError {
  const keyDiag = getGeminiKeyDiagnostics();
  if (!keyDiag.detected) {
    return {
      status: 503,
      code: 'AI_UNAVAILABLE',
      failureCategory: 'MISSING_ENV_VAR',
      message:
        'GEMINI_API_KEY environment variable is not configured on the server. Please set GEMINI_API_KEY in Settings > Secrets.',
      sanitizedProviderMessage: 'Missing GEMINI_API_KEY environment variable.',
    };
  }

  if (keyDiag.looksMalformed) {
    return {
      status: 400,
      code: 'MALFORMED_API_KEY',
      failureCategory: 'MALFORMED_API_KEY',
      message:
        'The configured GEMINI_API_KEY appears malformed (placeholder text, whitespace, or invalid length). Please update GEMINI_API_KEY in Settings > Secrets.',
      sanitizedProviderMessage: 'Configured GEMINI_API_KEY failed format sanity check.',
    };
  }

  const providerStatus = getErrStatus(err);
  const rawMsg = sanitizeProviderMessage(
    typeof err?.message === 'string'
      ? err.message
      : typeof err === 'string'
      ? err
      : 'Unknown Gemini API error'
  );
  const lower = rawMsg.toLowerCase();

  if (err?.code === 'SAFETY_FILTERED') {
    return {
      status: 422,
      providerStatus,
      code: 'SAFETY_FILTERED',
      failureCategory: 'SAFETY_FILTERED',
      message: rawMsg || 'Gemini safety filters blocked this request or response.',
      sanitizedProviderMessage: rawMsg.slice(0, 240),
      metadata: err?.metadata,
    };
  }

  if (err?.code === 'EMPTY_PROVIDER_RESPONSE' || err?.code === 'MAX_TOKENS_EMPTY') {
    return {
      status: 502,
      providerStatus,
      code: err.code,
      failureCategory: 'EMPTY_PROVIDER_RESPONSE',
      message: rawMsg,
      sanitizedProviderMessage: rawMsg.slice(0, 240),
      metadata: err?.metadata,
    };
  }

  if (isAuthOrKeyError(err)) {
    const isPerm = providerStatus === 403 || rawMsg.includes('PERMISSION_DENIED');
    return {
      status: isPerm ? 403 : 401,
      providerStatus: providerStatus || (isPerm ? 403 : 400),
      code: isPerm ? 'PERMISSION_DENIED' : 'API_KEY_INVALID',
      failureCategory: isPerm ? 'PERMISSION_DENIED' : 'API_KEY_INVALID',
      message: isPerm
        ? 'Gemini API returned 403 Permission Denied for this API key/project. Please check API enablement and permissions in Settings > Secrets.'
        : 'Gemini API rejected the API key (invalid or revoked key). Please verify GEMINI_API_KEY in Settings > Secrets.',
      sanitizedProviderMessage: rawMsg.slice(0, 240),
    };
  }

  if (isQuotaExhaustedError(err)) {
    return {
      status: 429,
      providerStatus: providerStatus || 429,
      code: 'QUOTA_EXHAUSTED',
      failureCategory: 'QUOTA_EXHAUSTED',
      message:
        'Gemini API quota or rate limit exceeded (429 RESOURCE_EXHAUSTED). Please wait briefly before retrying or check billing/quota in Settings > Secrets.',
      sanitizedProviderMessage: rawMsg.slice(0, 240),
    };
  }

  if (isUnsupportedModelError(err)) {
    return {
      status: 502,
      providerStatus: providerStatus || 404,
      code: 'UNSUPPORTED_MODEL',
      failureCategory: 'UNSUPPORTED_MODEL',
      message: `The requested Gemini model is unavailable or unsupported (${rawMsg.slice(0, 160)}).`,
      sanitizedProviderMessage: rawMsg.slice(0, 240),
    };
  }

  if (isServiceOverloadError(err)) {
    return {
      status: 503,
      providerStatus: providerStatus || 503,
      code: 'SERVICE_OVERLOAD',
      failureCategory: 'SERVICE_OVERLOAD',
      message:
        'Gemini API is temporarily overloaded (503 Service Unavailable). Please retry in a few moments.',
      sanitizedProviderMessage: rawMsg.slice(0, 240),
    };
  }

  if (
    providerStatus === 504 ||
    err?.code === 'AI_TIMEOUT' ||
    lower.includes('timed out') ||
    lower.includes('etimedout') ||
    err?.name === 'AbortError'
  ) {
    return {
      status: 504,
      providerStatus: providerStatus || 504,
      code: 'AI_TIMEOUT',
      failureCategory: 'AI_TIMEOUT',
      message: `${actionContext} timed out waiting for Gemini. Please try again.`,
      sanitizedProviderMessage: rawMsg.slice(0, 240),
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
      providerStatus,
      code: 'NETWORK_ERROR',
      failureCategory: 'NETWORK_ERROR',
      message: 'Unable to reach the Gemini API due to a network connectivity issue. Please retry.',
      sanitizedProviderMessage: rawMsg.slice(0, 240),
    };
  }

  return {
    status: 502,
    providerStatus,
    code: 'GEMINI_API_ERROR',
    failureCategory: 'GEMINI_API_ERROR',
    message: `${actionContext} failed: ${rawMsg.slice(0, 220)}`,
    sanitizedProviderMessage: rawMsg.slice(0, 240),
  };
}

export function sendGeminiError(
  res: Response,
  err: any,
  actionContext = 'AI request'
): Response {
  const classified = classifyGeminiError(err, actionContext);
  logGeminiDiagnostic('error_response', {
    action: actionContext,
    httpStatus: classified.status,
    code: classified.code,
    category: classified.failureCategory,
    providerStatus: classified.providerStatus,
    detail: classified.sanitizedProviderMessage.slice(0, 140),
  });
  return res.status(classified.status).json({
    error: classified.code,
    code: classified.code,
    failureCategory: classified.failureCategory,
    providerStatus: classified.providerStatus,
    metadata: classified.metadata,
    message: classified.message,
  });
}

export function safeParseJsonResponse<T = any>(
  rawTextOrResponse: string | any | undefined,
  actionContext = 'Structured AI Response',
  modelName = preferredWorkingModel || CANDIDATE_GEMINI_MODELS[0]
): T {
  const rawText =
    typeof rawTextOrResponse === 'string'
      ? rawTextOrResponse
      : rawTextOrResponse && typeof rawTextOrResponse === 'object'
        ? extractGeminiTextOrThrow(rawTextOrResponse, actionContext, modelName)
        : '';

  const text = (rawText || '').trim();
  if (!text) {
    throw buildEmptyResponseError({ candidateCount: 0 }, actionContext, modelName);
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
      const parseErr = new Error('Gemini returned malformed JSON.') as Error & {
        status?: number;
        code?: string;
      };
      parseErr.status = 502;
      parseErr.code = 'BACKEND_PARSING_ERROR';
      throw parseErr;
    }
  }
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      return reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// Resilient candidate model execution with bounded exponential backoff on 429/503 and immediate stop on auth/safety errors
export async function callWithCandidateModels<T>(
  actionName: string,
  operation: (modelName: string, signal?: AbortSignal) => Promise<T>,
  timeoutMs = DEFAULT_GEMINI_TIMEOUT_MS,
  externalSignal?: AbortSignal
): Promise<T> {
  let lastError: any = null;
  const models = getOrderedCandidateModels();
  const maxTransientPasses = 2;

  for (let pass = 0; pass < maxTransientPasses; pass++) {
    if (pass > 0) {
      const backoffMs = Math.min(2400, 650 * Math.pow(2, pass - 1) + Math.floor(Math.random() * 200));
      await sleepWithAbort(backoffMs, externalSignal);
    }

    let sawRetryableThisPass = false;

    for (const modelName of models) {
      if (externalSignal?.aborted) {
        throw Object.assign(new Error('Request cancelled'), { name: 'AbortError' });
      }
      try {
        logGeminiDiagnostic('request_started', {
          action: actionName,
          model: modelName,
          pass: pass + 1,
        });
        const result = await callGeminiWithTimeout(
          (signal) => operation(modelName, signal),
          timeoutMs,
          externalSignal
        );
        if (result) {
          markWorkingModel(modelName);
          return result;
        }
      } catch (err: any) {
        lastError = err;
        logGeminiDiagnostic('model_attempt_fallback', {
          action: actionName,
          model: modelName,
          pass: pass + 1,
          reason: sanitizeProviderMessage(err?.code || err?.message || String(err)).slice(0, 120),
        });
        if (isAuthOrKeyError(err) || err?.code === 'SAFETY_FILTERED' || err?.name === 'AbortError') {
          throw err;
        }
        if (isQuotaExhaustedError(err) || err?.code === 'AI_TIMEOUT') {
          markModelRateLimited(modelName, err?.code === 'AI_TIMEOUT' ? 60 * 1000 : 5 * 60 * 1000);
        }
        if (isTransientRetryableError(err)) {
          sawRetryableThisPass = true;
        }
      }
    }

    if (!sawRetryableThisPass) {
      break;
    }
  }

  throw lastError || new Error(`All candidate models failed for ${actionName}`);
}

export interface GeminiDiagnosticReport {
  ok: boolean;
  success: boolean;
  connectivity: 'SUCCESS' | 'FAILED';
  httpStatus: number;
  apiKeyDetected: boolean;
  hasGeminiKey: boolean;
  keySource: string;
  keyDiagnostics: ReturnType<typeof getGeminiKeyDiagnostics>;
  model: string;
  durationMs: number;
  latencyMs: number;
  candidateCount?: number;
  finishReason?: string;
  promptBlockReason?: string;
  extractedLength?: number;
  responsePreview?: string;
  exactMatch?: boolean;
  errorCode?: string;
  failureCategory?: string;
  providerStatus?: number;
  quotaStatus: 'ok' | 'exhausted' | 'unavailable';
  message: string;
}

export async function probeGeminiConnectivity(options?: {
  model?: string;
  expectedToken?: string;
  timeoutMs?: number;
}): Promise<GeminiDiagnosticReport> {
  const snapshot = getGeminiStatusSnapshot();
  const expectedToken = options?.expectedToken || 'PAKLINGO_AI_OK';
  const requestedModel = options?.model || snapshot.orderedModels[0] || CANDIDATE_GEMINI_MODELS[0];
  const keyDiag = snapshot.keyDiagnostics;
  const startedAt = Date.now();

  if (!keyDiag.detected) {
    return {
      ok: false,
      success: false,
      connectivity: 'FAILED',
      httpStatus: 503,
      apiKeyDetected: false,
      hasGeminiKey: false,
      keySource: keyDiag.source,
      keyDiagnostics: keyDiag,
      model: requestedModel,
      durationMs: 0,
      latencyMs: 0,
      errorCode: 'AI_UNAVAILABLE',
      failureCategory: 'MISSING_ENV_VAR',
      quotaStatus: 'unavailable',
      message:
        'GEMINI_API_KEY is missing from environment variables and .env.local/.env files.',
    };
  }

  if (keyDiag.looksMalformed) {
    return {
      ok: false,
      success: false,
      connectivity: 'FAILED',
      httpStatus: 400,
      apiKeyDetected: true,
      hasGeminiKey: true,
      keySource: keyDiag.source,
      keyDiagnostics: keyDiag,
      model: requestedModel,
      durationMs: 0,
      latencyMs: 0,
      errorCode: 'MALFORMED_API_KEY',
      failureCategory: 'MALFORMED_API_KEY',
      quotaStatus: 'unavailable',
      message:
        'GEMINI_API_KEY was found but appears malformed (invalid length, whitespace, or placeholder text).',
    };
  }

  const ai = getGemini();
  if (!ai) {
    return {
      ok: false,
      success: false,
      connectivity: 'FAILED',
      httpStatus: 503,
      apiKeyDetected: false,
      hasGeminiKey: false,
      keySource: keyDiag.source,
      keyDiagnostics: keyDiag,
      model: requestedModel,
      durationMs: 0,
      latencyMs: 0,
      errorCode: 'AI_UNAVAILABLE',
      failureCategory: 'MISSING_ENV_VAR',
      quotaStatus: 'unavailable',
      message: 'Failed to initialize Gemini client.',
    };
  }

  let usedModel = requestedModel;
  try {
    const response = options?.model
      ? await callGeminiWithTimeout(
          (signal) =>
            ai.models.generateContent({
              model: requestedModel,
              contents: `Reply with exactly: ${expectedToken}`,
              config: getFastModelConfig(requestedModel, { abortSignal: signal }),
            }),
          options?.timeoutMs || 20000
        )
      : await callWithCandidateModels(
          'Gemini Diagnostic Probe',
          (modelName, signal) => {
            usedModel = modelName;
            return ai.models.generateContent({
              model: modelName,
              contents: `Reply with exactly: ${expectedToken}`,
              config: getFastModelConfig(modelName, { abortSignal: signal }),
            });
          },
          options?.timeoutMs || 20000
        );

    const durationMs = Date.now() - startedAt;
    const meta = extractGeminiResponseMetadata(response);
    const text = meta.text;
    const exactMatch = text === expectedToken || text.includes(expectedToken);

    if (!text) {
      const emptyErr = buildEmptyResponseError(meta, 'Gemini diagnostic probe', usedModel);
      return {
        ok: false,
        success: false,
        connectivity: 'FAILED',
        httpStatus: emptyErr.status,
        apiKeyDetected: true,
        hasGeminiKey: true,
        keySource: keyDiag.source,
        keyDiagnostics: keyDiag,
        model: usedModel,
        durationMs,
        latencyMs: durationMs,
        candidateCount: meta.candidateCount,
        finishReason: meta.finishReason,
        promptBlockReason: meta.promptBlockReason,
        extractedLength: 0,
        exactMatch: false,
        errorCode: emptyErr.code,
        failureCategory: emptyErr.code,
        quotaStatus: 'ok',
        message: emptyErr.message,
      };
    }

    return {
      ok: true,
      success: true,
      connectivity: 'SUCCESS',
      httpStatus: 200,
      apiKeyDetected: true,
      hasGeminiKey: true,
      keySource: keyDiag.source,
      keyDiagnostics: keyDiag,
      model: usedModel,
      durationMs,
      latencyMs: durationMs,
      candidateCount: meta.candidateCount,
      finishReason: meta.finishReason,
      promptBlockReason: meta.promptBlockReason,
      extractedLength: text.length,
      responsePreview: text.slice(0, 120),
      exactMatch,
      quotaStatus: 'ok',
      message: exactMatch
        ? `Gemini API verified (${expectedToken}).`
        : 'Gemini API responded with non-empty text.',
    };
  } catch (err: any) {
    const durationMs = Date.now() - startedAt;
    const classified = classifyGeminiError(err, 'Gemini diagnostic probe');
    return {
      ok: false,
      success: false,
      connectivity: 'FAILED',
      httpStatus: classified.status,
      apiKeyDetected: true,
      hasGeminiKey: true,
      keySource: keyDiag.source,
      keyDiagnostics: keyDiag,
      model: usedModel,
      durationMs,
      latencyMs: durationMs,
      errorCode: classified.code,
      failureCategory: classified.failureCategory,
      providerStatus: classified.providerStatus,
      quotaStatus: classified.code === 'QUOTA_EXHAUSTED' ? 'exhausted' : 'unavailable',
      message: classified.message,
    };
  }
}
