import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

const names = new Map(), taken = new Set();
function shortName(key, hash) {
  if (names.has(key)) return names.get(key);
  let h = hash(key), i = 0, n;
  do { n = 's' + (h + hash(key + i)).slice(i, i + 2).padEnd(2, '0'); i++; } while (taken.has(n));
  taken.add(n); names.set(key, n);
  return n;
}

export default {
  preprocess: vitePreprocess(),
  compilerOptions: {
    // Scoped-CSS class = 's' + hash instead of Svelte's default 'svelte-' + hash (same hash input, so the same
    // uniqueness). The class is repeated on every scoped element in every compiled template, so the shorter prefix
    // saves about 6 B per occurrence: ~3.7 KB eager and ~0.8 KB lazy JS at the slice checkpoint (ADR-006 addendum,
    // 2026-12-13). Rendering is unchanged: no CSS or test selects on the generated class name.
    // Three characters (2026-12-19): 's' + 2 of the hash. Two files never share a name: a clash takes the next free one.
    cssHash: ({ css, filename, hash }) => shortName(filename === '(unknown)' ? css : (filename ?? css), hash),
  },
};
