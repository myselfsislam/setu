// Duplicate resolver (architecture §7.3 step 8, IND-7, UX Q8). Effect at the edge; fetch is injectable for tests.
// Best effort: budget 10 s total, 9 s per call, concurrency 4, at most 20 lookups. Only scheme codes already in the
// user's data are sent (IND-11). The result is never persisted.
import type { Holding, ResolveOptions } from '../types.ts';

export type FetchJson = (url: string, signal: AbortSignal) => Promise<unknown>;
const defaultFetchJson: FetchJson = (url, signal) => fetch(url, { signal }).then(r => (r.ok ? r.json() : null));

export async function resolveLegacyMfIsins(holdings: readonly Holding[], o: ResolveOptions = {},
  fetchJson: FetchJson = defaultFetchJson, budgetMs = 10_000): Promise<Map<string, string>> {
  const todo = holdings.filter(h => h && h.cty === 'in' && h.src === 'mf' && !h.isin && /^\d{1,9}$/.test(String(h.code ?? ''))).slice(0, 20);
  const out = new Map<string, string>(), total = todo.length;
  let done = 0, next = 0;
  o.onProgress?.(0, total);
  if (!total) return out;
  const deadline = AbortSignal.timeout(budgetMs), sig = o.signal ? AbortSignal.any([o.signal, deadline]) : deadline;
  const worker = async () => {
    while (next < todo.length && !sig.aborted) {
      const h = todo[next++];
      try {
        const call = AbortSignal.any([sig, AbortSignal.timeout(9_000)]);
        // Race the call against its own signal so a fetch that ignores abort can never overrun the budget.
        const j = await Promise.race([
          fetchJson(`https://api.mfapi.in/mf/${h.code}/latest`, call),
          new Promise<never>((_, rej) => {
            if (call.aborted) rej(call.reason);
            call.addEventListener('abort', () => rej(call.reason), { once: true });
          }),
        ]) as { meta?: Record<string, unknown> } | null;
        if (sig.aborted) break;
        for (const k of ['isin_growth', 'isin_div_reinvestment']) {
          const v = String(j?.meta?.[k] ?? '');
          if (/^IN[A-Z0-9]{9}\d$/.test(v)) out.set(v, h.id);
        }
      } catch { /* best effort */ }
      o.onProgress?.(++done, total);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, total) }, worker));
  o.signal?.throwIfAborted();
  return out;
}
