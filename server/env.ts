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

let initialized = false;
let detectedGeminiKeySource: GeminiKeySource = 'missing';

/**
 * Loads environment variables consistently from .env.local and .env files
 * without ever overwriting non-empty variables provided by the host runtime
 * (such as AI Studio Settings > Secrets or Cloud Run environment variables).
 */
export function loadServerEnv(): void {
  if (initialized) return;
  initialized = true;

  const isProd = process.env.NODE_ENV === 'production';
  const cwd = process.cwd();

  // Normalize any pre-existing empty string values so fallback env files can populate them
  for (const [key, val] of Object.entries(process.env)) {
    if (typeof val === 'string' && val.trim() === '') {
      delete process.env[key];
    }
  }

  // Track keys that already came from the host environment
  const hostEnvKeys = new Set(
    Object.entries(process.env)
      .filter(([, v]) => typeof v === 'string' && v.trim().length > 0)
      .map(([k]) => k)
  );

  if (hostEnvKeys.has('GEMINI_API_KEY')) {
    detectedGeminiKeySource = 'environment';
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
        const value = typeof rawValue === 'string' ? rawValue.trim() : '';
        if (!value) continue;

        // Only set if not already set with a non-empty value from a higher-priority source
        if (!process.env[key] || process.env[key]!.trim() === '') {
          process.env[key] = value;
          if (key === 'GEMINI_API_KEY' && detectedGeminiKeySource === 'missing') {
            detectedGeminiKeySource = source;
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
  const raw = process.env.GEMINI_API_KEY;
  return typeof raw === 'string' ? raw.trim() : '';
}

export function getGeminiKeySource(): GeminiKeySource {
  loadServerEnv();
  const key = getGeminiApiKey();
  if (!key) return 'missing';
  return detectedGeminiKeySource === 'missing' ? 'environment' : detectedGeminiKeySource;
}

// Initialize immediately on module load
loadServerEnv();
