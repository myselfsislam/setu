#!/usr/bin/env node
// svelte-check with a pre-existing-error baseline (ADR-000 build health).
// main carried 14 type errors on 2026-12-12. Five were fixed additively (types.ts, vite-env.d.ts); the rest sit in
// frozen src/lib/finance.ts (behaviour frozen; no edits allowed) and categories.ts. This gate fails on ANY error that
// is not in scripts/check-baseline.json, and on any baseline error count going UP. Fixing one only shrinks the list.
// Usage: node scripts/check-baseline.mjs [--update]
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const BASE = new URL('./check-baseline.json', import.meta.url);
const r = spawnSync('npx', ['svelte-check', '--tsconfig', './tsconfig.json', '--output', 'machine'], { encoding: 'utf8' });
if (r.error) { console.error(r.error); process.exit(2); }
const errors = r.stdout.split('\n').filter(l => / ERROR /.test(l)).map(l => {
  const m = / ERROR "([^"]+)" \d+:\d+ "(.*)"$/.exec(l);
  return m ? `${m[1]} :: ${m[2].split('\\n')[0]}` : l;
});
const count = k => errors.filter(e => e === k).length;
const keys = [...new Set(errors)].sort();
if (process.argv.includes('--update')) {
  writeFileSync(BASE, JSON.stringify(Object.fromEntries(keys.map(k => [k, count(k)])), null, 2) + '\n');
  console.log(`baseline written: ${errors.length} errors`);
  process.exit(0);
}
const base = JSON.parse(readFileSync(BASE, 'utf8'));
const fresh = keys.filter(k => count(k) > (base[k] ?? 0));
const summary = r.stdout.split('\n').find(l => / COMPLETED /.test(l)) ?? '';
console.log(`svelte-check: ${errors.length} errors (baseline ${Object.values(base).reduce((a, b) => a + b, 0)}) ${summary.replace(/^\d+ /, '')}`);
if (fresh.length) {
  console.error('NEW type errors (not in scripts/check-baseline.json):\n  ' + fresh.join('\n  '));
  process.exit(1);
}
