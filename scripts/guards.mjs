#!/usr/bin/env node
// Source guard greps (architecture §14, SEC-D3/D6, ADR-000/ADR-006). Needs `main` available (CI: fetch-depth 0).
import { readFileSync, readdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const fail = [], warn = [];
const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
const src = walk('src');
const text = f => readFileSync(f, 'utf8');
const base = process.env.GUARD_BASE || 'origin/main';
const git = c => { try { return execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };
const ref = git(`git rev-parse --verify ${base}`) ? base : (git('git rev-parse --verify main') ? 'main' : null);

// legacy.html is frozen (ADR-000). Change this only for an edit the owner has approved.
// 2026-12-19: the privacy wording on two screens, which promised more than sync does.
// 2026-12-20: accounts are managed in the new app; the old sign-in screens, which sent the password itself, are gone.
// The same day: it picks up what other tabs saved before it saves or syncs, so it can't undo their changes.
const LEGACY_SHA256 = '7ccde584cb8386bc3127ee8338877663d54133e1a8e59e832a3db826d16936d2';
if (createHash('sha256').update(readFileSync('legacy.html')).digest('hex') !== LEGACY_SHA256) fail.push('legacy.html changed (frozen, ADR-000)');

for (const f of src) {
  const t = text(f);
  if (/12000|12_000|12,000/.test(t)) fail.push(`${f}: literal 12000 (ISA rules live in isaRules.ts)`);
  // Only the account code may read the sign-in session (2026-12-19: accounts moved into this app).
  if (/getItem\(\s*['"]setu-sync['"]/.test(t) || (/(const|let) \w+ = ['"]setu-sync['"]/.test(t) && !/src\/lib\/(sync\/client|storeModel)\.ts$/.test(f))) fail.push(`${f}: reads setu-sync (Q10/SEC-D6: key enumeration only)`);
}
if (ref) {
  const added = (git(`git diff --name-only --diff-filter=A ${ref} -- src`) ?? '').split('\n').filter(Boolean);
  for (const f of added) if (/\{@html/.test(text(f))) fail.push(`${f}: {@html} in a new file (IND-10)`);
  const deps = j => JSON.stringify(JSON.parse(j).dependencies ?? {});
  const mainPkg = git(`git show ${ref}:package.json`);
  if (mainPkg && deps(mainPkg) !== deps(text('package.json'))) fail.push('package.json dependencies differ from main (no new runtime deps)');
  const fin = git(`git diff ${ref} -- src/lib/finance.ts`) ?? '';
  if (/^-(?!--)/m.test(fin)) fail.push('src/lib/finance.ts has removed/changed lines (additions only)');
} else warn.push('no main ref: git-based guards skipped');
for (const f of src.filter(f => f.startsWith('src/lib/import/'))) {
  if (/Object\.assign\(/.test(text(f))) warn.push(`${f}: Object.assign( (SEC-D3 advisory: never merge parsed objects into a Holding)`);
}
for (const f of src.filter(f => /\.(svelte|ts)$/.test(f) && !f.endsWith('lazy.ts'))) {
  if (/from ['"][^'"]*(IsaSheet|ImportSheet|MoneySheet|HoldingSheet|AccountSheet)\.svelte['"]/.test(text(f))) fail.push(`${f}: static import of a lazy sheet (ADR-006)`);
  if (/from ['"](\$lib|\.\.?\/[^'"]*)\/import(\/index)?(\.ts)?['"]/.test(text(f)) && !/components\/(ImportSheet|ImportPreview)\.svelte$/.test(f) && !f.startsWith('src/lib/import/')) {
    fail.push(`${f}: static import of $lib/import outside the lazy import sheet (ADR-006)`);
  }
  if (/from ['"][^'"]*wealth\/isaWrite(\.ts)?['"]/.test(text(f)) && !/components\/IsaSheet\.svelte$/.test(f)) fail.push(`${f}: ISA writers imported outside IsaSheet (ADR-006)`);
}
for (const w of warn) console.warn('warn: ' + w);
if (fail.length) { console.error('guards FAILED:\n  ' + fail.join('\n  ')); process.exit(1); }
console.log(`guards OK (${src.length} files, base ${ref ?? 'none'})`);
