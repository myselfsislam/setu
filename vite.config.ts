import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { resolve } from 'node:path';

const isProd = process.env.NODE_ENV === 'production';

export default defineConfig({
  plugins: [svelte()],
  root: '.',
  // Dev serves from root; prod assets reference /setu/dist/
  base: isProd ? '/setu/dist/' : '/',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: { app: resolve(import.meta.dirname, 'v2.html') },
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
    open: '/v2.html',
  },
});
