import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

export type GeminiKeySource =
  | 'environment'
  | '.env.local'
  | '.env.development.local'
  | '.env.development'
  | '.env'
  | 'missing';

export interface GeminiKeyDiagnostics {
  detected: boolean;
  source: GeminiKeySource;
  envVarName: 'GEMINI_API_KEY' | 'GOOGLE_API_KEY' | 'API_KEY' | 'none';
  length: number;
  wasQuoted: boolean;
  looksMalformed: boolean;
}

let initialized = false;
let detectedGeminiKeySource: GeminiKeySource = 'missing';
let detectedEnvVarName: GeminiKeyDiagnostics['envVarName'] = 'none';
let detectedQuotedKey = false;

function sanitizeEnvValue(rawValue: unknown): { value: string; wasQuoted: boolean } {
  if (typeof rawValue !== 'string') {
    return { value: '', wasQuoted: false };
  }
  const trimmed = rawValue.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  const hasDoubleQuotes = trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2;
  const hasSingleQuotes = trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2;
  const wasQuoted = hasDoubleQuotes || hasSingleQuotes;
  const unquoted = wasQuoted ? trimmed.slice(1, -1).trim() : trimmed;
  return { value: unquoted, wasQuoted };
}

/**
 * Loads environment variables consistently from .env.local, .env.development*, and .env
 * without ever overwriting non-empty variables provided by the host runtime
 * (such as AI Studio Settings > Secrets or Cloud Run environment variables).
 */
export function loadServerEnv(): void {
  if (initialized) return;
  initialized = true;

  const isProd = process.env.NODE_ENV === 'production';
  const cwd = process.cwd();

  // Normalize any pre-existing empty string values
  for (const [key, val] of Object.entries(process.env)) {
    if (typeof val === 'string' && val.trim() === '') {
      delete process.env[key];
    }
  }

  for (const keyName of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'API_KEY'] as const) {
    if (typeof process.env[keyName] === 'string') {
      const cleaned = sanitizeEnvValue(process.env[keyName]);
      if (cleaned.wasQuoted) {
        detectedQuotedKey = true;
      }
      if (cleaned.value) {
        process.env[keyName] = cleaned.value;
        if (!process.env.GEMINI_API_KEY) {
          process.env.GEMINI_API_KEY = cleaned.value;
        }
        if (detectedGeminiKeySource === 'missing') {
          detectedGeminiKeySource = 'environment';
          detectedEnvVarName = keyName;
        }
      } else {
        delete process.env[keyName];
      }
    }
  }

  // Precedence (highest local priority first): .env.local > .env.development.local > .env.development > .env
  const candidates: Array<{ file: string; source: GeminiKeySource }> = isProd
    ? [
        { file: '.env.local', source: '.env.local' },
        { file: '.env', source: '.env' },
      ]
    : [
        { file: '.env.local', source: '.env.local' },
        { file: '.env.development.local', source: '.env.development.local' },
        { file: '.env.development', source: '.env.development' },
        { file: '.env', source: '.env' },
      ];

  for (const { file, source } of candidates) {
    const fullPath = path.resolve(cwd, file);
    if (!fs.existsSync(fullPath)) continue;

    try {
      const content = fs.readFileSync(fullPath, 'utf-8');
      const parsed = dotenv.parse(content);
      for (const [key, rawValue] of Object.entries(parsed)) {
        const cleaned = sanitizeEnvValue(rawValue);
        if (!cleaned.value) continue;

        if (!process.env[key] || process.env[key]!.trim() === '') {
          process.env[key] = cleaned.value;
          if (
            (key === 'GEMINI_API_KEY' || key === 'GOOGLE_API_KEY' || key === 'API_KEY') &&
            detectedGeminiKeySource === 'missing'
          ) {
            detectedGeminiKeySource = source;
            detectedEnvVarName = key;
            if (cleaned.wasQuoted) {
              detectedQuotedKey = true;
            }
          }
        }
      }
    } catch (err) {
      console.warn(`[PakLingo Env] Failed to parse ${file}:`, err);
    }
  }
}

export function getGeminiApiKey(): string {
  loadServerEnv();
  for (const keyName of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'API_KEY'] as const) {
    const cleaned = sanitizeEnvValue(process.env[keyName]);
    if (cleaned.wasQuoted) {
      detectedQuotedKey = true;
    }
    if (cleaned.value) {
      if (detectedEnvVarName === 'none') {
        detectedEnvVarName = keyName;
      }
      return cleaned.value;
    }
  }
  return '';
}

export function getGeminiKeySource(): GeminiKeySource {
  loadServerEnv();
  const key = getGeminiApiKey();
  if (!key) return 'missing';
  return detectedGeminiKeySource === 'missing' ? 'environment' : detectedGeminiKeySource;
}

export function getGeminiKeyDiagnostics(): GeminiKeyDiagnostics {
  const key = getGeminiApiKey();
  const source = getGeminiKeySource();
  const looksPlaceholder =
    !key ||
    key.includes('your_') ||
    key.includes('YOUR_') ||
    key === 'changeme' ||
    key.length < 20 ||
    /\s/.test(key);

  return {
    detected: Boolean(key),
    source,
    envVarName: key ? (detectedEnvVarName === 'none' ? 'GEMINI_API_KEY' : detectedEnvVarName) : 'none',
    length: key.length,
    wasQuoted: detectedQuotedKey,
    looksMalformed: Boolean(key) && looksPlaceholder,
  };
}

// Initialize immediately on module load
loadServerEnv();
