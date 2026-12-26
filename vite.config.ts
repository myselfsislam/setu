import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { resolve } from 'node:path';
import { execSync } from 'node:child_process';
import { setuCsp } from './scripts/csp.mjs';
import { bundleBudget } from './scripts/bundle-budget.mjs';

// Build id for Settings "About this device" (architecture §12). SETU_BUILD_ID wins (CI), then the git sha.
const buildId = process.env.SETU_BUILD_ID || (() => {
  try { return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return 'dev'; }
})();

export default defineConfig({
  plugins: [
    svelte(),
    setuCsp(),                                          // SEC-D1: build only
    bundleBudget({ eager: 177_705, lazy: 156_000 }),     // L-15 / ADR-006: hard caps, build only. Lazy was 125,000 until QuickSheet (21 KB), 147,000 until AddSpendSheet moved out of eager
  ],
  root: '.',
  base: '/setu/',
  define: { __BUILD__: JSON.stringify(buildId) },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 0,                 // no data: scripts/assets needed under the CSP
    modulePreload: { polyfill: false },   // no inline polyfill script under script-src 'self'
    rollupOptions: {
      input: { app: resolve(import.meta.dirname, 'index.html') },
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
  resolve: {
    alias: { $lib: resolve(import.meta.dirname, 'src/lib') },
  },
  server: {
    open: '/setu/',
  },
});
