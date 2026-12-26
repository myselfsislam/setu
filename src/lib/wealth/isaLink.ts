// LAZY (AddSpendSheet, QuickSheet). A Spending entry in Investments can name the ISA it was paid into (`item.isa`).
// The entry and the ISA change in the same write, so the balance and the allowance follow when it is added, changed or deleted.
// Pure: a new state, input untouched. An ISA that is gone, or a payment already removed in Wealth, is left alone.
import type { AppState, ContribKind, DatedAmount, Holding, SpendItem } from '../types.ts';
import { isIsa } from './isa.ts';
import { taxYearOf } from './taxYear.ts';

const n = (v: unknown) => Number(v) || 0;
const plus = (a: unknown, b: number) => Math.max(0, Math.round((n(a) + b) * 1e6) / 1e6);
const isEtf = (h: Holding) => h.src === 'etf';
/** ISAs a payment in pounds can go into. Shares need a number of units, so they are bought in Wealth. */
export const payable = (s: AppState): Holding[] => (Array.isArray(s.holdings) ? s.holdings : []).filter(h => h && isIsa(h) && (!h.src || isEtf(h)));
export const isaName = (h: Holding): string => {
  const t = h.type === 'cashisa' ? 'Cash ISA' : 'Stocks & Shares ISA', name = h.provider || h.name || t;
  return /\bisa\b/i.test(name) ? name : `${name} ${t}`;
};
/** For a new entry: the ISA used last, or the only one. '' = there are several, so the person chooses. */
export function usualIsa(s: AppState): string {
  const L = payable(s).filter(h => !h.sip), last = s.items.filter(x => x.cat === 'invest').sort((a, b) => n(b.created) - n(a.created))[0]?.isa;
  return L.find(h => h.id === last)?.id ?? (L.length === 1 && payable(s).length === 1 ? L[0].id : '');
}

function move(h: Holding, by: number, today: string): Holding {
  const value = plus(h.value, by);
  // A blank "Total paid in" stays blank: a guess would invent a return (ADR-005 rule 3)
  const out: Holding = { ...h, value, paid: n(h.paid) > 0 || !n(h.value) ? plus(h.paid, by) : 0 };
  // A live price works its own value out from the purchases
  if (!isEtf(h)) out.hist = [...(h.hist ?? []).filter(x => x[0] !== today), [today, value] as DatedAmount].sort((a, b) => a[0].localeCompare(b[0]));
  return out;
}
/** Someone who moved to the UK this tax year: an ISA with nothing listed counts its balance (isa.ts). Listing one payment
 *  would drop that, so the balance they already had is listed first. */
const newcomer = (moved: string | undefined, today: string) => !!moved && moved >= taxYearOf(today).start && moved <= today;
function credit(h: Holding, x: SpendItem, kind: ContribKind, today: string, moved?: string): Holding {
  const listed = h.contrib?.length || h.isaXfer?.length || h.tx?.length, out = move(h, x.amt, today);
  if (!listed && n(h.value) > 0 && newcomer(moved, today)) out.contrib = [[moved!, n(h.value)]];
  if (isEtf(h)) out.tx = [...(h.tx ?? []), { id: x.id, d: x.date, amt: x.amt }].sort((a, b) => a.d.localeCompare(b.d));
  else out[kind] = [...(out[kind] ?? []), [x.date, x.amt] as DatedAmount].sort((a, b) => a[0].localeCompare(b[0]));
  return out;
}
/** null = the payment isn't there any more. */
function debit(h: Holding, x: SpendItem, today: string, moved?: string): { h: Holding; kind: ContribKind } | null {
  const tidy = (o: Holding): Holding => {
    const c = o.contrib;
    return c?.length === 1 && !o.isaXfer?.length && !o.tx?.length && newcomer(moved, today) && c[0][0] === moved && n(c[0][1]) === n(o.value) ? { ...o, contrib: [] } : o;
  };
  if (isEtf(h)) return h.tx?.some(t => t.id === x.id) ? { h: tidy({ ...move(h, -x.amt, today), tx: h.tx.filter(t => t.id !== x.id) }), kind: 'contrib' } : null;
  for (const kind of ['contrib', 'isaXfer'] as const) {   // it may have been marked as a transfer since
    const i = (h[kind] ?? []).findIndex(t => t[0] === x.date && n(t[1]) === n(x.amt));
    if (i >= 0) return { h: tidy({ ...move(h, -x.amt, today), [kind]: h[kind]!.filter((_, j) => j !== i) }), kind };
  }
  return null;
}
const linked = (x?: SpendItem) => (x?.cat === 'invest' && x.isa) || '';

function relink(s: AppState, old: SpendItem | undefined, next: SpendItem | undefined, today: string): AppState {
  const from = linked(old), to = linked(next), moved = s.profile?.moved;
  if (!from && !to || from === to && old!.amt === next!.amt && old!.date === next!.date) return s;
  let kind: ContribKind = 'contrib', gone = false;
  const each = (id: string, fn: (h: Holding) => Holding) => { s = { ...s, holdings: (s.holdings ?? []).map(h => (h?.id === id && payable(s).includes(h) ? fn(h) : h)) }; };
  if (from) each(from, h => { const r = debit(h, old!, today, moved); gone = !r; if (r && from === to) kind = r.kind; return r?.h ?? h; });
  if (to && !(gone && from === to)) each(to, h => credit(h, next!, kind, today, moved));
  return s;
}
export const addEntries = (s: AppState, items: SpendItem[], today: string): AppState =>
  items.reduce((t, x) => ({ ...relink(t, undefined, x, today), items: [...t.items, x] }), s);
/** Compares with the saved entry, not the one the form opened with: another tab may have changed it. */
export function changeEntry(s: AppState, x: SpendItem, today: string): AppState {
  const old = s.items.find(y => y.id === x.id);
  return old ? { ...relink(s, old, x, today), items: s.items.map(y => (y.id === x.id ? { ...y, ...x } : y)) } : s;
}
export function removeEntry(s: AppState, id: string, today: string): AppState {
  const old = s.items.find(y => y.id === id);
  return old ? { ...relink(s, old, undefined, today), items: s.items.filter(y => y.id !== id) } : s;
}
