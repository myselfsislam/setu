// LAZY. Fetches live prices and saves them. Only a fund's code leaves the device (mfapi.in); share and ETF prices
// come from this site's own news.json.
import { get } from 'svelte/store';
import { appState, tryUpdate } from '../store';
import { isoDay } from '../daily';
import type { AppState } from '../types';
import { addEtfPrices, addFundPrices, addStockPrices, isLive, refreshHoldings, type PriceFile } from './live';

const HOUR = 36e5;
const json = async (url: string, ms: number): Promise<unknown> => {
  const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
};
let file: Promise<PriceFile> | null = null;
export function priceFile(): Promise<PriceFile> {
  return file ??= (json('news.json?t=' + Math.floor(Date.now() / HOUR), 8000) as Promise<PriceFile>).catch(e => { file = null; throw e; });
}
export const searchFunds = async (q: string): Promise<[string, string][]> =>
  ((await json('https://api.mfapi.in/mf/search?q=' + encodeURIComponent(q), 9000)) as { schemeCode: number; schemeName: string }[])
    .map(x => [String(x.schemeCode), String(x.schemeName)]);

/** Saves only if something changed, so opening Wealth doesn't stop an Undo from working. */
function apply(fn: (s: AppState) => AppState) {
  const f = (s: AppState) => refreshHoldings(fn(s), isoDay(new Date())), s = get(appState);
  if (f(s) !== s) tryUpdate(f);
}
/** When each fund was last asked for, so one that fails isn't asked for again on every visit. */
const asked = new Map<string, number>();
let busy: Promise<void> | null = null;
/** Values at the saved prices straight away, then again when newer prices arrive. Without a connection the saved ones stay. */
export async function refreshPrices(): Promise<void> {
  if (busy) { await busy; }
  return busy = run().finally(() => { busy = null; });
}
async function run(): Promise<void> {
  apply(s => s);
  const s = get(appState), L = (Array.isArray(s.holdings) ? s.holdings : []).filter(h => h && isLive(h) && h.code);
  const stale = (src: string, hours: number) => [...new Set(L.filter(h => h.src === src).map(h => String(h.code)))].filter(c => !(Date.now() - (s.px?.[`${src}:${c}`]?.at ?? 0) < hours * HOUR));
  const funds = stale('mf', 12).filter(c => Date.now() - (asked.get(c) ?? 0) > HOUR / 6), shares = stale('stk', 6);
  // One file holds every ETF, so its own time counts: an ETF it doesn't list isn't asked for again on each visit.
  const etfs = Date.now() - (s.etfAt ?? 0) < 6 * HOUR ? [] : stale('etf', 6);
  const got: ((s: AppState) => AppState)[] = [];
  await Promise.all([
    ...funds.map(async c => { asked.set(c, Date.now()); try { const j = await json('https://api.mfapi.in/mf/' + encodeURIComponent(c), 9000); got.push(t => addFundPrices(t, c, j)); } catch { /* keep the saved prices */ } }),
    shares.length + etfs.length ? priceFile().then(j => {
      for (const c of shares) got.push(t => addStockPrices(t, c, j));
      if (etfs.length) got.push(t => addEtfPrices(t, j));
    }).catch(() => {}) : null,
  ]);
  if (got.length) apply(t => got.reduce((a, f) => f(a), t));
}
