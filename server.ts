import './server/env.js';
import express from 'express';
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
const PORT = 3000;

app.set('trust proxy', 1);
app.use(securityHeadersMiddleware);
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

// Health check endpoint (no secrets exposed)
app.get('/api/health', (_req, res) => {
  const aiStatus = getGeminiStatusSnapshot();
  res.json({
    status: 'ok',
    hasGeminiKey: aiStatus.hasGeminiKey,
    keySource: aiStatus.keySource,
    models: aiStatus.candidateModels,
    preferredModel: aiStatus.preferredModel,
    rateLimitedModels: aiStatus.rateLimitedModels,
    timestamp: new Date().toISOString(),
  });
});

// Live AI connectivity diagnostic endpoint (executes a real Gemini probe)
app.get('/api/health/ai', async (_req, res) => {
  const probe = await probeGeminiConnectivity();
  return res.status(probe.ok ? 200 : probe.hasGeminiKey ? 502 : 503).json({
    ...probe,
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

app.use(safeApiErrorHandler);

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PakLingo AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
