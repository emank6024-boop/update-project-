import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const BACKEND_PORT = process.env.API_PORT || process.env.BACKEND_PORT || '3001';
const API_PROXY_TARGET =
  process.env.VITE_DEV_API_PROXY || `http://127.0.0.1:${BACKEND_PORT}`;

function sendJsonBackendUnavailable(res: any, route: string) {
  if (res.headersSent) return;
  res.statusCode = 503;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(
    JSON.stringify({
      error: 'API_BACKEND_UNREACHABLE',
      code: 'API_BACKEND_UNREACHABLE',
      route,
      message:
        'Backend API server is not reachable. Start the full-stack server with "npm run dev" (Express + Vite on port 3000) or run the Express backend on VITE_DEV_API_PROXY.',
    })
  );
}

/**
 * Ensures /api/* requests NEVER fall through to Vite's SPA index.html (HTTP 200 HTML)
 * when Vite dev or preview server runs standalone.
 */
function apiRoutingGuardPlugin(): Plugin {
  const guardMiddleware = (req: any, res: any, next: () => void) => {
    const reqPath = String(req.url || '').split('?')[0].toLowerCase();
    if (reqPath === '/api' || reqPath.startsWith('/api/')) {
      return sendJsonBackendUnavailable(res, reqPath);
    }
    return next();
  };

  return {
    name: 'paklingo-api-routing-guard',
    configureServer(server) {
      if (server.config.server?.middlewareMode) return;
      // Run after Vite's proxy middleware so only unproxied/missed /api calls are caught before SPA HTML fallback
      return () => {
        server.middlewares.use(guardMiddleware);
      };
    },
    configurePreviewServer(server) {
      return () => {
        server.middlewares.use(guardMiddleware);
      };
    },
  };
}

const apiProxyConfig = {
  '/api': {
    target: API_PROXY_TARGET,
    changeOrigin: true,
    secure: false,
    configure(proxy: any) {
      proxy.on('error', (_err: any, req: any, res: any) => {
        const route = String(req?.url || '/api').split('?')[0];
        sendJsonBackendUnavailable(res, route);
      });
    },
  },
};

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), apiRoutingGuardPlugin()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
    proxy: apiProxyConfig,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    proxy: apiProxyConfig,
  },
});
