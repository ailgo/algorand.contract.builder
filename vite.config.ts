import { defineConfig } from 'vite';

// base './' so the built site can be served from any path. In development the page is on :4040 and
// the companion on :4041; the proxy keeps the two on one origin, as they are when the companion
// serves the built site itself.
export default defineConfig({
  base: './',
  define: { global: 'globalThis' },
  server: { proxy: { '/api': 'http://127.0.0.1:4041' } },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
