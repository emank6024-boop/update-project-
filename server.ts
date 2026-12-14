import './server/env.js';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';

// Routers
import { adminRouter } from './server/adminRoutes.js';
import { authRouter } from './server/authRoutes.js';
import { governmentRouter } from './server/routes/governmentRoutes.js';
import { chatRouter } from './server/routes/chatRoutes.js';
import { teacherRouter } from './server/routes/teacherRoutes.js';
import { medicalRouter } from './server/routes/medicalRoutes.js';
import { legalRouter } from './server/routes/legalRoutes.js';
import { farmerRouter } from './server/routes/farmerRoutes.js';
import { translateRouter } from './server/routes/translateRoutes.js';
import { ttsRouter } from './server/routes/ttsRoutes.js';
import { factCheckRouter } from './server/routes/factCheckRoutes.js';
import { pslRouter } from './server/routes/pslRoutes.js';
import { documentRouter } from './server/routes/documentRoutes.js';
import { imageRouter } from './server/routes/imageRoutes.js';
import { resourceRouter } from './server/routes/resourceRoutes.js';
import { workspaceRouter } from './server/routes/workspaceRoutes.js';
import { adminStore } from './server/adminStore.js';
import { getGeminiStatusSnapshot, probeGeminiConnectivity } from './server/geminiService.js';
import {
  apiCorsMiddleware,
  apiRateLimiter,
  safeApiErrorHandler,
  securityHeadersMiddleware,
} from './server/securityMiddleware.js';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', 1);
app.use(securityHeadersMiddleware);
app.use(
  '/mediapipe/wasm',
  express.static(path.join(process.cwd(), 'node_modules/@mediapipe/tasks-vision/wasm'), {
    maxAge: '7d',
  })
);
app.use('/api', apiCorsMiddleware);
app.use('/api', apiRateLimiter);
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

// Track API performance metrics (real latency & response success rate)
app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/admin') || req.path.startsWith('/health')) {
    return next();
  }
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    adminStore.recordApiPerformance(duration, res.statusCode < 500);
  });
  next();
});

interface RegisteredRouteInfo {
  methods: string[];
  path: string;
}

function normalizeRouterPrefix(regexp: RegExp | undefined): string {
  if (!regexp) return '';
  const src = regexp.source || '';
  if (src === '^\\/?$' || src === '^\\/?(?=\\/|$)') return '';
  const cleaned = src
    .replace(/^\^/, '')
    .replace(/\(\?=\\\/\|\$\)$/, '')
    .replace(/\\\/\?\$$/, '')
    .replace(/\\\//g, '/')
    .replace(/\(\?:\(\[\^\\\/]\+\?\)\)/g, ':param');
  return cleaned === '/' ? '' : cleaned;
}

function collectRegisteredRoutes(target: any, prefix = ''): RegisteredRouteInfo[] {
  const stack = target?._router?.stack || target?.stack || [];
  const discovered: RegisteredRouteInfo[] = [];

  for (const layer of stack) {
    if (layer?.route) {
      const rawPath = layer.route.path;
      const paths = Array.isArray(rawPath) ? rawPath : [rawPath];
      const methods = Object.entries(layer.route.methods || {})
        .filter(([, enabled]) => Boolean(enabled))
        .map(([m]) => m.toUpperCase());

      for (const p of paths) {
        if (p === '*') continue;
        const fullPath = `${prefix}${p === '/' && prefix ? '' : p}`.replace(/\/+/g, '/');
        discovered.push({ methods, path: fullPath || '/' });
      }
    } else if (layer?.name === 'router' && layer?.handle?.stack) {
      const mountPrefix = `${prefix}${normalizeRouterPrefix(layer.regexp)}`;
      discovered.push(...collectRegisteredRoutes(layer.handle, mountPrefix));
    }
  }

  return discovered.filter((r) => r.path.startsWith('/api'));
}

// Health check endpoint (no secrets exposed)
app.get('/api/health', (_req, res) => {
  const aiStatus = getGeminiStatusSnapshot();
  const routes = collectRegisteredRoutes(app);
  res.json({
    status: 'ok',
    backendAvailable: true,
    geminiKeyDetected: aiStatus.hasGeminiKey ? 'YES' : 'NO',
    hasGeminiKey: aiStatus.hasGeminiKey,
    keySource: aiStatus.keySource,
    selectedModel: aiStatus.preferredModel,
    models: aiStatus.candidateModels,
    preferredModel: aiStatus.preferredModel,
    rateLimitedModels: aiStatus.rateLimitedModels,
    registeredRouteCount: routes.length,
    timestamp: new Date().toISOString(),
  });
});

// Diagnostic endpoint listing all live registered backend API routes
app.get('/api/diagnostics/routes', (_req, res) => {
  const aiStatus = getGeminiStatusSnapshot();
  const routes = collectRegisteredRoutes(app);
  res.json({
    status: 'ok',
    backendAvailable: true,
    geminiKeyDetected: aiStatus.hasGeminiKey ? 'YES' : 'NO',
    selectedModel: aiStatus.preferredModel,
    totalRoutes: routes.length,
    routes,
    timestamp: new Date().toISOString(),
  });
});

// Live AI connectivity diagnostic endpoint (executes a real Gemini probe)
app.get('/api/health/ai', async (_req, res) => {
  const probe = await probeGeminiConnectivity();
  return res.status(probe.httpStatus).json({
    ...probe,
    backendAvailable: true,
    geminiKeyDetected: probe.apiKeyDetected ? 'YES' : 'NO',
    selectedModel: probe.model,
    testStatus: probe.connectivity,
    sanitizedError: probe.ok ? null : probe.message,
    timestamp: new Date().toISOString(),
  });
});

// Explicit Gemini connection diagnostic test (verifies key, model, latency & PAKLINGO_AI_OK response)
app.post('/api/diagnostics/gemini', async (req, res) => {
  const requestedModel = typeof req.body?.model === 'string' && req.body.model.trim()
    ? req.body.model.trim()
    : undefined;
  const probe = await probeGeminiConnectivity({
    model: requestedModel,
    expectedToken: 'PAKLINGO_AI_OK',
    timeoutMs: 20000,
  });
  return res.status(probe.httpStatus).json({
    ...probe,
    backendAvailable: true,
    geminiKeyDetected: probe.apiKeyDetected ? 'YES' : 'NO',
    selectedModel: probe.model,
    testStatus: probe.connectivity,
    sanitizedError: probe.ok ? null : probe.message,
    timestamp: new Date().toISOString(),
  });
});

// Mount domain routes
app.use(authRouter);
app.use(adminRouter);
app.use(workspaceRouter);
app.use(governmentRouter);
app.use(chatRouter);
app.use(teacherRouter);
app.use(medicalRouter);
app.use(legalRouter);
app.use(farmerRouter);
app.use(translateRouter);
app.use(ttsRouter);
app.use(factCheckRouter);
app.use(pslRouter);
app.use(documentRouter);
app.use(imageRouter);
app.use(resourceRouter);

// Explicit JSON 404 guard so unmatched /api/* requests NEVER fall through to Vite/SPA HTML fallback
app.all('/api/*', (req, res) => {
  return res.status(404).json({
    error: 'API_ROUTE_NOT_FOUND',
    code: 'API_ROUTE_NOT_FOUND',
    method: req.method,
    path: (req.originalUrl || req.url || '').split('?')[0],
    message: `API route ${req.method} ${(req.originalUrl || req.url || '').split('?')[0]} is not registered on this server.`,
  });
});
app.use('/api', (req, res) => {
  return res.status(404).json({
    error: 'API_ROUTE_NOT_FOUND',
    code: 'API_ROUTE_NOT_FOUND',
    method: req.method,
    path: (req.originalUrl || req.url || '').split('?')[0],
    message: `API route ${req.method} ${(req.originalUrl || req.url || '').split('?')[0]} is not registered on this server.`,
  });
});

app.use(safeApiErrorHandler);

async function startServer() {
  const distPath = path.join(process.cwd(), 'dist');
  const distIndexPath = path.join(distPath, 'index.html');
  const isCompiledCjsBundle = typeof __filename === 'string' && __filename.endsWith('.cjs');
  const isProduction =
    process.env.NODE_ENV === 'production' ||
    (isCompiledCjsBundle && fs.existsSync(distIndexPath));

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use((req, res, next) => {
      const reqPath = (req.originalUrl || req.path || '').split('?')[0].toLowerCase();
      if (reqPath === '/api' || reqPath.startsWith('/api/')) {
        return res.status(404).json({
          error: 'API_ROUTE_NOT_FOUND',
          code: 'API_ROUTE_NOT_FOUND',
          method: req.method,
          path: reqPath,
          message: `API route ${req.method} ${reqPath} is not registered on this server.`,
        });
      }
      return vite.middlewares(req, res, next);
    });
  } else {
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      const reqPath = (req.originalUrl || req.path || '').split('?')[0].toLowerCase();
      if (reqPath === '/api' || reqPath.startsWith('/api/')) {
        return res.status(404).json({
          error: 'API_ROUTE_NOT_FOUND',
          code: 'API_ROUTE_NOT_FOUND',
          method: req.method,
          path: reqPath,
          message: `API route ${req.method} ${reqPath} is not registered on this server.`,
        });
      }
      if (!fs.existsSync(distIndexPath)) {
        return res.status(503).json({
          error: 'FRONTEND_NOT_BUILT',
          message: 'Frontend bundle not found. Run npm run build first.',
        });
      }
      return res.sendFile(distIndexPath);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `PakLingo AI server running on http://0.0.0.0:${PORT} (mode: ${isProduction ? 'production' : 'development'})`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start PakLingo AI server:', err);
  process.exit(1);
});
