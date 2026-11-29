import { readFileSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

export default defineConfig({
  root: 'src/client',
  publicDir: '../../public',
  // Only variables starting with PUBLIC_ are built into the browser bundle (SEC-1).
  envPrefix: 'PUBLIC_',
  // Public build facts only, never secrets (SEC-1).
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [react(), tailwindcss()],
  build: {
    outDir: '../../dist/client',
    emptyOutDir: true,
    sourcemap: false, // SEC-3: no source maps in production
    // Never inline assets as data: URLs. Small font subsets would otherwise be inlined, and the CSP
    // only allows fonts from the app's own origin (font-src 'self').
    assetsInlineLimit: 0,
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:3000' },
  },
});
