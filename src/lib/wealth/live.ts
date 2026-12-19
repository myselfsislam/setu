// LAZY (prices.ts, HoldingSheet). Investments that follow a live price, and ones that grow at a fixed rate.
// Port of the old app's hCalc, extendSIP, valueOn and refreshLinked: same fields, same figures. tests/parity.py compares them.
import { addDays, isoDay } from '../daily.ts';
import type { AppState, DatedAmount, Holding, LegacyTx, PxSeries } from '../types.ts';

const n = (v: unknown) => Number(v) || 0;
const noon = (d: string) => +new Date(d + 'T12:00');
const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const isLive = (h: Holding) => h.src === 'mf' || h.src === 'etf' || h.src === 'stk';
export const pxKey = (h: Holding) => `${h.src}:${h.code}`;
type Px = Record<string, PxSeries> | undefined;
const pts = (px: Px, k: string): DatedAmount[] => px?.[k]?.pts ?? [];
const lastPx = (px: Px, k: string) => pts(px, k).at(-1) ?? null;
/** The price on a day, or the next one after it (weekends, holidays). */
const pxOn = (px: Px, k: string, d: string) => (pts(px, k).find(x => x[0] >= d) ?? lastPx(px, k))?.[1] ?? null;

export function monthlyDates(start: string, day: number, end: string): string[] {
  const out: string[] = [];
  for (let y = +start.slice(0, 4), m = +start.slice(5, 7) - 1; out.length <= 600; m++) {
    const d = isoDay(new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()), 12));
    if (d > end) break;
    if (d >= start) out.push(d);
  }
  return out;
}
const byDate = (L: LegacyTx[]) => L.sort((a, b) => a.d.localeCompare(b.d));

export interface Live { holding: Holding; units: number; last: DatedAmount | null }
/** Units, value and money put in, at the latest price. Without a price the saved value stays. */
export function valueLive(h0: Holding, px: Px, today: string): Live {
  const h = JSON.parse(JSON.stringify(h0)) as Holding, k = pxKey(h), last = lastPx(px, k), tx = (h.tx = Array.isArray(h.tx) ? h.tx : []), hold = h.hold;
  if (h.sip) {
    for (const d of monthlyDates(h.sip.start, h.sip.day, today)) {
      const id = 'sip-' + d.slice(0, 7);
      if (!tx.some(t => t.id === id)) tx.push({ id, d, amt: n(h.sip.amt), sip: 1 });
    }
    byDate(tx);
  }
  if (!last) {
    h.paid = (hold ? n(hold.paid) || n(hold.value) : 0) + tx.reduce((t, x) => t + n(x.amt), 0);
    return { holding: h, units: 0, last };
  }
  let units = 0, paid = 0;
  if (h.src === 'stk') {
    if (hold) { units += n(hold.units); paid += n(hold.paid); }
    for (const t of tx) { units += n(t.units); paid += n(t.amt); if (!t.px && t.units) t.px = t.amt / t.units; }
    paid ||= units * last[1];
  } else {
    const hp = hold && pxOn(px, k, hold.d);
    if (hold && hp) {
      if (hold.known && n(hold.units) > 0) hold.value = hold.units! * hp; else hold.units = n(hold.value) / hp;
      units += hold.units!; paid += n(hold.paid) || n(hold.value);
    }
    for (const t of tx) {
      const p = pxOn(px, k, t.d);
      if (p && t.d <= last[0]) { t.px = p; t.units = t.amt / p; }
      if (t.units) { units += t.units; paid += n(t.amt); }
    }
  }
  h.value = units * last[1]; h.paid = paid;
  return { holding: h, units, last };
}

/** % a year added between updates. EPF 8.25% (2025-26) and PPF 7.1% unless the person set their own. */
export const RATE_DEFAULT: Record<string, number> = { epf: 8.25, ppf: 7.1 };
export const rateOf = (h: Holding) => (h.rate != null && h.rate !== '' ? n(h.rate) : RATE_DEFAULT[h.type] ?? 0);
function grown(h: Holding, today: string): number | null {
  const r = rateOf(h), at = (h.hist ?? []).filter(x => x[0] <= today).at(-1);
  return r && at ? (today > at[0] ? n(at[1]) * Math.pow(1 + r / 100, (noon(today) - noon(at[0])) / 31557600000) : n(at[1])) : null;
}
/** The same state if nothing changed. */
export function refreshHoldings(s: AppState, today: string): AppState {
  let changed = false;
  const holdings = (Array.isArray(s.holdings) ? s.holdings : []).map(h => {
    if (!h || typeof h !== 'object') return h;
    let next = h;
    if (isLive(h)) next = valueLive(h, s.px, today).holding;
    else { const v = grown(h, today); if (v !== null && v !== h.value) next = { ...h, value: v }; }
    if (next === h || JSON.stringify(next) === JSON.stringify(h)) return h;
    changed = true; return next;
  });
  return changed ? { ...s, holdings } : s;
}

// ── Prices ──
/** Daily for 120 days, weekly before that, 700 at most: saved data must stay small. */
function thin(L: DatedAmount[], now: number): DatedAmount[] {
  const cut = isoDay(new Date(now - 120 * 864e5)); let week = '';
  return L.filter(([d]) => {
    if (d >= cut) return true;
    const t = new Date(d + 'T12:00'), w = t.getFullYear() + '-' + Math.floor((+t - +new Date(t.getFullYear(), 0, 1)) / 6048e5);
    return w !== week && !!(week = w);
  }).slice(-700);
}
const save = (s: AppState, k: string, v: PxSeries): AppState => ({ ...s, px: { ...s.px, [k]: v } });
export function addFundPrices(s: AppState, code: string, j: unknown, now = Date.now()): AppState {
  const o = j as { data?: { date: string; nav: string }[]; meta?: { scheme_name?: string } } | null;
  const L = (Array.isArray(o?.data) ? o!.data : []).map(x => [String(x?.date).split('-').reverse().join('-'), +x?.nav] as DatedAmount)
    .filter(x => x[1] > 0 && ISO.test(x[0])).sort((a, b) => a[0].localeCompare(b[0]));
  return L.length < 2 ? s : save(s, 'mf:' + code, { at: now, name: String(o?.meta?.scheme_name ?? ''), cur: 'INR', pts: thin(L, now) });
}
export interface PriceFile {
  prices?: Record<string, { name: string; cur: string; pts: DatedAmount[] }>;
  stocks?: { dates?: string[]; s?: Record<string, { n: string; c: (number | null)[]; l?: number; lt?: string; d1?: number | null }> };
}
export function addStockPrices(s: AppState, sym: string, j: PriceFile, now = Date.now()): AppState {
  const o = j.stocks?.s?.[sym];
  if (!o) return s;
  const L = (j.stocks!.dates ?? []).flatMap((d, i) => (o.c[i] != null ? [[d, o.c[i]] as DatedAmount] : []));
  if (o.lt && o.l) { if (L.length && L.at(-1)![0] >= o.lt) L.pop(); L.push([o.lt, o.l]); }
  return L.length ? save(s, 'stk:' + sym, { at: now, name: o.n, cur: 'INR', pts: L, d1: o.d1 }) : s;
}
export function addEtfPrices(s: AppState, j: PriceFile, now = Date.now()): AppState {
  const L = Object.entries(j.prices ?? {}).filter(([, o]) => o?.pts?.length && o.cur === 'GBP');
  return L.length ? { ...L.reduce((t, [k, o]) => save(t, 'etf:' + k, { at: now, name: o.name, cur: 'GBP', pts: o.pts }), s), etfAt: now, etfList: L.map(([k, o]) => [k, o.name]) } : s;
}

// ── Edits ──
export type Purchase =
  | { mode: 'hold'; amt: number; paid: number; units?: number; sip?: number; day?: number }   // already owned: what it's worth (funds) or how many (shares)
  | { mode: 'lump'; amt: number; d: string; units?: number }
  | { mode: 'sip'; amt: number; day: number; d: string };
export function addPurchase(h: Holding, o: Purchase, today: string, id: string): Holding {
  const tx = [...(h.tx ?? [])], d = 'd' in o && ISO.test(o.d) && o.d <= today ? o.d : today;
  if (o.mode === 'hold') {
    const hold = o.units ? { d: today, units: o.units, paid: o.paid } : { d: today, value: o.amt, paid: o.paid || o.amt };
    return { ...h, tx, value: o.amt, paid: o.paid || o.amt, hold, ...(o.sip ? { sip: { amt: o.sip, day: o.day || 1, start: addDays(today, 1) } } : {}) };
  }
  if (o.mode === 'sip') return { ...h, tx, sip: { amt: o.amt, day: o.day, start: d } };
  tx.push(o.units ? { id, d, amt: o.amt, units: o.units, px: o.amt / o.units } : { id, d, amt: o.amt });
  return { ...h, tx: byDate(tx), value: n(h.value) + o.amt, paid: n(h.paid) + o.amt };   // until the price is known
}
const mark = (h: Holding, v: number, today: string): Holding =>
  ({ ...h, value: v, hist: [...(h.hist ?? []).filter(x => x[0] !== today), [today, v] as DatedAmount].sort((a, b) => a[0].localeCompare(b[0])) });
export interface Manual { name?: string; type?: string; value?: number; paid?: number; rate?: number | ''; goal?: string }
/** Only the fields given change. A new value is also remembered for today. */
export function editHolding(h: Holding, o: Manual, today: string): Holding {
  const { value, ...rest } = o;
  return value === undefined ? { ...h, ...rest } : mark({ ...h, ...rest }, value, today);
}
export const addMoney = (h: Holding, amt: number, today: string): Holding => mark({ ...h, paid: n(h.paid) + amt }, n(h.value) + amt, today);
export const GOALS = [['retire', 'Retirement in India'], ['home', 'Home in India'], ['emergency', 'Emergency fund'], ['none', 'Not for a goal']];
export const goalOf = (h: Holding) => h.goal || (h.cty === 'uk' && ['savings', 'cashisa', 'pb'].includes(h.type) ? 'emergency' : h.cty === 'in' && h.type === 'fd' ? 'home' : 'retire');
