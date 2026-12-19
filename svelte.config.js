import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

export default {
  preprocess: vitePreprocess(),
  compilerOptions: {
    // Scoped-CSS class = 's' + hash instead of Svelte's default 'svelte-' + hash (same hash input, so the same
    // uniqueness). The class is repeated on every scoped element in every compiled template, so the shorter prefix
    // saves about 6 B per occurrence: ~3.7 KB eager and ~0.8 KB lazy JS at the slice checkpoint (ADR-006 addendum,
    // 2026-12-13). Rendering is unchanged: no CSS or test selects on the generated class name.
    cssHash: ({ css, filename, hash }) => `s${hash(filename === '(unknown)' ? css : (filename ?? css))}`,
  },
};
