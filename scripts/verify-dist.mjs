#!/usr/bin/env node
// SEC-D1 / SEC-T7 post-build assertion (architecture §11, §14): the first element child of <head> in dist/index.html is
// the CSP meta with exactly the policy in scripts/csp.mjs, a no-referrer meta exists, charset stays in the first 1,024
// bytes, and there is no inline script. Also checks the L-15 report exists and both lazy sheets are split out.
import { readFileSync, existsSync } from 'node:fs';
import { CSP } from './csp.mjs';

const fail = [];
const html = readFileSync('dist/index.html', 'utf8');
const head = /<head[^>]*>([\s\S]*?)<\/head>/i.exec(html)?.[1] ?? '';
const first = /^\s*(<[^>]+>)/.exec(head)?.[1] ?? '';
const attr = (tag, n) => new RegExp(`${n}="([^"]*)"`, 'i').exec(tag)?.[1].replace(/&#39;/g, "'");   // Vite may write quotes as &#39;; browsers read both the same
if (!/^<meta\b/i.test(first) || attr(first, 'http-equiv') !== 'Content-Security-Policy') fail.push(`first <head> child is not the CSP meta: ${first.slice(0, 80)}`);
else if (attr(first, 'content') !== CSP) fail.push('CSP content differs from scripts/csp.mjs');
if (!/<meta[^>]+name="referrer"[^>]+content="no-referrer"/i.test(head)) fail.push('missing <meta name="referrer" content="no-referrer">');
const cs = html.search(/<meta charset/i);
if (cs < 0 || cs > 1024) fail.push(`<meta charset> at byte ${cs} (must be within 1,024)`);
if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(html)) fail.push('inline <script> found (script-src is self only)');
if (!existsSync('.cache/bundle-report.json')) fail.push('missing .cache/bundle-report.json (bundle budget plugin did not run)');
else {
  const r = JSON.parse(readFileSync('.cache/bundle-report.json', 'utf8'));
  for (const name of ['IsaSheet', 'ImportSheet', 'MoneySheet', 'HoldingSheet', 'AccountSheet', 'QuickSheet', 'AddSpendSheet']) {
    if (!Object.keys(r.lazy.files).some(f => f.includes(`/${name}-`))) fail.push(`${name} is not a lazy chunk`);
    if (Object.keys(r.eager.files).some(f => f.includes(`/${name}-`))) fail.push(`${name} leaked into the eager closure`);
  }
  console.log(`L-15 eager ${r.eager.raw}/${r.eager.cap} B (gzip ${r.eager.gz}) · lazy ${r.lazy.raw}/${r.lazy.cap} B (gzip ${r.lazy.gz})`);
}
// The store listing and the sitemap point to these pages, and they link to each other.
for (const f of ['privacy.html', 'support.html']) {
  if (!existsSync(`dist/${f}`)) { fail.push(`${f} is not in the build`); continue; }
  for (const [, to] of readFileSync(`dist/${f}`, 'utf8').matchAll(/(?:href="|url\()(?!https?:|#)([^")]+)/g)) if (!existsSync(`dist/${to}`)) fail.push(`${f} links to ${to}, which is not in the build`);
}
if (fail.length) { console.error('verify-dist FAILED:\n  ' + fail.join('\n  ')); process.exit(1); }
console.log('verify-dist OK: CSP first in <head>, no-referrer, charset at byte ' + cs + ', no inline script, lazy sheets split');
