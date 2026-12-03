import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// Two build targets share one codebase:
//  - default: served by the Node server (server/index.js) from dist/web
//  - artifact: self-contained bundle for the Claude artifact host (dist/artifact)
const target = process.env.ATRV_TARGET === 'artifact' ? 'artifact' : 'web';
export default defineConfig({
  root: path.resolve(__dirname),
  base: './',
  plugins: [react()],
  define: { __ATRV_TARGET__: JSON.stringify(target) },
  build: {
    outDir: path.resolve(__dirname, '..', 'dist', target),
    emptyOutDir: true,
    assetsDir: 'assets',
    chunkSizeWarningLimit: 900,
  },
  server: { proxy: { '/api': 'http://localhost:8080' } },
});
