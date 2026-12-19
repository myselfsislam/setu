// L-15 / ADR-006 gate as a build-only Vite plugin. Eager = entry chunks + transitive STATIC imports (parsed before
// first paint); lazy = every other JS chunk (reachable only through import()). Both caps are uncompressed bytes on
// disk and HARD fails. Gzip (level 9) is reported, not gated. Writes .cache/bundle-report.json (outside dist/).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

/** @param {{ eager: number, lazy: number, reportDir?: string }} o @returns {import('vite').Plugin} */
export function bundleBudget({ eager: eagerCap, lazy: lazyCap, reportDir = '.cache' }) {
  let outDir = 'dist', root = process.cwd();
  return {
    name: 'setu:bundle-budget',
    apply: 'build',
    enforce: 'post',
    configResolved(c) { outDir = resolve(c.root, c.build.outDir); root = c.root; },
    writeBundle(_o, bundle) {
      const chunks = Object.values(bundle).filter(c => c.type === 'chunk');
      const byName = new Map(chunks.map(c => [c.fileName, c]));
      const eager = new Set(), q = chunks.filter(c => c.isEntry).map(c => c.fileName);
      while (q.length) {
        const f = q.pop();
        if (eager.has(f)) continue;
        eager.add(f);
        q.push(...(byName.get(f)?.imports ?? []));
      }
      const size = f => { const b = readFileSync(join(outDir, f)); return { raw: b.length, gz: gzipSync(b, { level: 9 }).length }; };
      const sum = fs => fs.reduce((t, f) => { const s = size(f); return { raw: t.raw + s.raw, gz: t.gz + s.gz }; }, { raw: 0, gz: 0 });
      const lazyFiles = chunks.map(c => c.fileName).filter(f => !eager.has(f));
      const E = sum([...eager]), L = sum(lazyFiles);
      const per = fs => Object.fromEntries(fs.map(f => [f, size(f).raw]));
      const report = { eager: { ...E, cap: eagerCap, files: per([...eager]) }, lazy: { ...L, cap: lazyCap, files: per(lazyFiles) } };
      const dir = resolve(root, reportDir);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'bundle-report.json'), JSON.stringify(report, null, 2) + '\n');
      console.log(`[L-15] eager ${E.raw} B (gzip ${E.gz}) / cap ${eagerCap} · lazy ${L.raw} B (gzip ${L.gz}) / cap ${lazyCap}`);
      const over = [E.raw > eagerCap && `eager ${E.raw} > ${eagerCap}`, L.raw > lazyCap && `lazy ${L.raw} > ${lazyCap}`].filter(Boolean);
      if (over.length) this.error(`L-15 budget exceeded: ${over.join('; ')}`);
    },
  };
}
