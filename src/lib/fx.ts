// FX cache chain (architecture §7.4) and lazy USD->INR (§7.3 step 7). SEC-D5 bands on live, cached and manual rates.
import type { FxMeta, FxSource } from './types.ts';
import { fxSane, safeJsonParse } from './safety.ts';

export const FX_KEY = 'setu-fx';
export const FX_USD_KEY = 'setu-fx-usd';
export const DEFAULT_GBP_INR = 129;
/** Cache record. `at` = the day we fetched (main's format); `date` = Frankfurter's rate date (added this cycle). */
export interface FxCache { rate: number; at: string; date?: string }
export interface KV { getItem(k: string): string | null; setItem(k: string, v: string): void }

export function readCache(ls: KV, key: string): FxCache | null {
  try {
    const v = safeJsonParse(ls.getItem(key) ?? 'null') as Partial<FxCache> | null;
    if (v && typeof v.rate === 'number' && typeof v.at === 'string') return { rate: v.rate, at: v.at, date: typeof v.date === 'string' ? v.date : undefined };
  } catch { /* corrupt cache -> ignored */ }
  return null;
}

/** Start-up chain: today's cache -> last cache of any date ("rate from <date>") -> 129 ("default rate"). */
export function pickGbpInr(cache: FxCache | null, today: string): FxMeta {
  if (cache && fxSane('gbpInr', cache.rate)) {
    return { rate: cache.rate, at: cache.date ?? cache.at, source: cache.at === today ? 'live' : 'cache' };
  }
  return { rate: DEFAULT_GBP_INR, at: null, source: 'default' };
}

export interface UsdRate { rate: number; at: string; source: FxSource }
export interface UsdDeps { fetch: typeof fetch; ls: KV; today: string }

/** Lazy USD->INR for USD-only rows. today's cache -> live (5 s) -> last cache -> null. Out-of-band = unavailable. */
export async function ensureUsdInr(signal?: AbortSignal, deps?: Partial<UsdDeps>): Promise<UsdRate | null> {
  const ls = deps?.ls ?? localStorage, f = deps?.fetch ?? fetch, today = deps?.today ?? new Date().toISOString().slice(0, 10);
  const c = readCache(ls, FX_USD_KEY);
  if (c && c.at === today && fxSane('usdInr', c.rate)) return { rate: c.rate, at: c.date ?? c.at, source: 'live' };
  try {
    const t = AbortSignal.timeout(5000), sig = signal ? AbortSignal.any([signal, t]) : t;
    const r = await f('https://api.frankfurter.dev/v1/latest?base=USD&symbols=INR', { signal: sig });
    if (r.ok) {
      const j = (await r.json()) as { rates?: { INR?: unknown }; date?: unknown };
      const rate = j?.rates?.INR, date = typeof j?.date === 'string' ? j.date : today;
      if (fxSane('usdInr', rate)) {
        try { ls.setItem(FX_USD_KEY, JSON.stringify({ rate, at: today, date })); } catch { /* quota: still usable */ }
        return { rate, at: date, source: 'live' };
      }
    }
  } catch {
    signal?.throwIfAborted();
  }
  if (c && fxSane('usdInr', c.rate)) return { rate: c.rate, at: c.date ?? c.at, source: 'cache' };
  return null;
}
