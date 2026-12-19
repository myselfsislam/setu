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
let file: Promise<PriceFile> | null = null, hour = 0;
/** Kept for an hour: the file is updated a few times a day. */
export function priceFile(): Promise<PriceFile> {
  const now = Math.floor(Date.now() / HOUR);
  if (now !== hour) { file = null; hour = now; }
  return file ??= (json('news.json?t=' + now, 8000) as Promise<PriceFile>).catch(e => { file = null; throw e; });
}
export const searchFunds = async (q: string): Promise<[string, string][]> =>
  ((await json('https://api.mfapi.in/mf/search?q=' + encodeURIComponent(q), 9000)) as { schemeCode: number; schemeName: string }[])
    .map(x => [String(x.schemeCode), String(x.schemeName)]);

/** Saves only if something changed. Quiet, so prices that arrive late don't stop an Undo from working. */
function apply(fn: (s: AppState) => AppState) {
  const f = (s: AppState) => refreshHoldings(fn(s), isoDay(new Date())), s = get(appState);
  if (f(s) !== s) tryUpdate(f, true);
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
  // Each is saved as it arrives, so one slow answer doesn't hold back the rest.
  await Promise.all([
    ...funds.map(async c => { asked.set(c, Date.now()); try { const j = await json('https://api.mfapi.in/mf/' + encodeURIComponent(c), 9000); apply(t => addFundPrices(t, c, j)); } catch { /* keep the saved prices */ } }),
    shares.length + etfs.length ? priceFile().then(j => apply(s0 => {
      const t = shares.reduce((a, c) => addStockPrices(a, c, j), s0);
      return etfs.length ? addEtfPrices(t, j) : t;
    })).catch(() => {}) : null,
  ]);
}
