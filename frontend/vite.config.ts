/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In dev the frontend is served by the Vite dev server on a different origin
// than the Backend_API. Rather than enable CORS, we proxy `/api` (and the
// Socket.IO endpoint) to the backend so `VITE_API_BASE_URL=/api` works exactly
// as it does behind the production nginx reverse proxy.
//
// The proxy target is configurable so it works both inside docker-compose
// (where the backend is reachable as `http://backend:3000`) and when running
// the dev server directly on the host. Defaults to the compose service name.
const proxyTarget = process.env.VITE_DEV_PROXY_TARGET ?? 'http://backend:3000';

export default defineConfig({
  plugins: [react()],
  // The default cache dir (node_modules/.vite) can be left root-owned by an
  // earlier containerized run; allow overriding it with a writable location.
  cacheDir: process.env.VITE_CACHE_DIR || undefined,
  server: {
    proxy: {
      // Strip the `/api` prefix before forwarding (backend has no prefix).
      '/api': {
        target: proxyTarget,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
      // Socket.IO realtime transport (WebSocket + polling fallback).
      '/socket.io': {
        target: proxyTarget,
        changeOrigin: true,
        ws: true,
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
});
