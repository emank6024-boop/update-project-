import { Request, Response, NextFunction } from 'express';

interface RateBucket {
  timestamps: number[];
}

interface RatePolicy {
  id: string;
  maxRequests: number;
  windowMs: number;
  label: string;
}

const buckets = new Map<string, RateBucket>();

// Periodically prune stale buckets so memory stays bounded
setInterval(() => {
  const now = Date.now();
  const maxWindowMs = 5 * 60 * 1000;
  for (const [key, bucket] of buckets.entries()) {
    const fresh = bucket.timestamps.filter((ts) => now - ts < maxWindowMs);
    if (fresh.length === 0) {
      buckets.delete(key);
    } else {
      bucket.timestamps = fresh;
    }
  }
}, 2 * 60 * 1000).unref();

function getClientIdentifier(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const forwardedIp =
    typeof forwarded === 'string'
      ? forwarded.split(',')[0].trim()
      : Array.isArray(forwarded) && forwarded.length > 0
      ? forwarded[0].trim()
      : '';
  const ip = forwardedIp || req.ip || req.socket?.remoteAddress || 'unknown';
  const auth = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
  const tokenHint = auth.startsWith('Bearer ') ? `_${auth.slice(7, 19)}` : '';
  return `${ip}${tokenHint}`;
}

function resolveRatePolicy(req: Request): RatePolicy | null {
  const path = (req.originalUrl || req.path || '').split('?')[0];

  // Keep basic liveness & route diagnostic probes exempt
  if (path === '/api/health' || path === '/api/diagnostics/routes') {
    return null;
  }

  // Tighter window for authentication & admin login endpoints (brute-force protection)
  if (
    path.startsWith('/api/auth/login') ||
    path.startsWith('/api/auth/register') ||
    path.startsWith('/api/auth/forgot-password') ||
    path.startsWith('/api/auth/reset-password') ||
    path.startsWith('/api/admin/login') ||
    path.startsWith('/api/admin/setup') ||
    path.startsWith('/api/admin/firebase-login')
  ) {
    return {
      id: 'auth',
      maxRequests: 25,
      windowMs: 5 * 60 * 1000,
      label: 'authentication',
    };
  }

  // AI inference & live probe endpoints
  if (
    path.startsWith('/api/chat') ||
    path.startsWith('/api/teacher') ||
    path.startsWith('/api/medical') ||
    path.startsWith('/api/legal') ||
    path.startsWith('/api/farmer') ||
    path.startsWith('/api/government') ||
    path.startsWith('/api/translate') ||
    path.startsWith('/api/fact-check') ||
    path.startsWith('/api/psl') ||
    path.startsWith('/api/documents') ||
    path.startsWith('/api/tts') ||
    path === '/api/health/ai' ||
    path === '/api/diagnostics/gemini'
  ) {
    return {
      id: 'ai',
      maxRequests: 45,
      windowMs: 60 * 1000,
      label: 'AI service',
    };
  }

  // General API endpoints
  if (path.startsWith('/api/')) {
    return {
      id: 'api',
      maxRequests: 180,
      windowMs: 60 * 1000,
      label: 'API',
    };
  }

  return null;
}

export function apiRateLimiter(req: Request, res: Response, next: NextFunction) {
  const policy = resolveRatePolicy(req);
  if (!policy) return next();

  const clientKey = `${policy.id}:${getClientIdentifier(req)}`;
  const now = Date.now();
  const windowStart = now - policy.windowMs;

  const bucket = buckets.get(clientKey) || { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((ts) => ts > windowStart);

  if (bucket.timestamps.length >= policy.maxRequests) {
    const oldest = bucket.timestamps[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + policy.windowMs - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.setHeader('X-RateLimit-Limit', String(policy.maxRequests));
    res.setHeader('X-RateLimit-Remaining', '0');
    return res.status(429).json({
      error: 'RATE_LIMITED',
      code: 'RATE_LIMITED',
      message: `Too many ${policy.label} requests. Please wait ${retryAfterSec}s and try again.`,
      retryAfterSeconds: retryAfterSec,
    });
  }

  bucket.timestamps.push(now);
  buckets.set(clientKey, bucket);

  res.setHeader('X-RateLimit-Limit', String(policy.maxRequests));
  res.setHeader(
    'X-RateLimit-Remaining',
    String(Math.max(0, policy.maxRequests - bucket.timestamps.length))
  );
  next();
}

function isOriginAllowed(origin: string, req: Request): boolean {
  try {
    const originUrl = new URL(origin);
    const originHost = originUrl.host.toLowerCase();
    const requestHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();

    if (requestHost && originHost === requestHost) {
      return true;
    }

    const appUrl = (process.env.APP_URL || '').trim();
    if (appUrl) {
      try {
        const appHost = new URL(appUrl).host.toLowerCase();
        if (originHost === appHost) return true;
      } catch {
        // ignore malformed APP_URL
      }
    }

    const hostname = originUrl.hostname.toLowerCase();
    if (hostname === 'localhost' || hostname === '127.0.0.1') {
      return true;
    }

    if (
      hostname.endsWith('.run.app') ||
      hostname.endsWith('.aistudio.google.com') ||
      hostname.endsWith('.googleusercontent.com')
    ) {
      return originUrl.protocol === 'https:';
    }

    return false;
  } catch {
    return false;
  }
}

export function apiCorsMiddleware(req: Request, res: Response, next: NextFunction) {
  const originHeader = req.headers.origin;
  if (typeof originHeader === 'string' && originHeader.trim()) {
    const origin = originHeader.trim();
    if (!isOriginAllowed(origin, req)) {
      if (req.method === 'OPTIONS') {
        return res.status(403).json({
          error: 'CORS_ORIGIN_DENIED',
          message: 'Cross-origin request denied for this origin.',
        });
      }
      return res.status(403).json({
        error: 'CORS_ORIGIN_DENIED',
        message: 'Cross-origin request denied for this origin.',
      });
    }

    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  next();
}

export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '0');
  next();
}

export function safeApiErrorHandler(
  err: any,
  req: Request,
  res: Response,
  next: NextFunction
) {
  if (res.headersSent) {
    return next(err);
  }

  // Catch invalid JSON bodies from express.json() cleanly
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: 'INVALID_JSON',
      code: 'INVALID_JSON',
      message: 'Malformed JSON request body.',
    });
  }

  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({
      error: 'PAYLOAD_TOO_LARGE',
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request payload exceeds the maximum allowed size.',
    });
  }

  const path = (req.originalUrl || req.path || '').split('?')[0];
  if (path.startsWith('/api')) {
    console.error(`[API Error] ${req.method} ${path}:`, err?.message || 'Unexpected error');
    return res.status(500).json({
      error: 'INTERNAL_SERVER_ERROR',
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected server error occurred. Please try again.',
    });
  }

  return next(err);
}
