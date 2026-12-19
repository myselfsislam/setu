// LAZY, pure. Which data is synced, and how two copies become one. `base` is what both had at the last sync, so a change
// made on either side is kept, deletions included. If both changed the same value, `l` wins.
import type { AppState, IndiaItem, Profile, UKItem } from '../types.ts';

/** The old app's list, plus `split`. Prices, the lock and backup dates belong to one device. */
export const SYNCED = ['v', 'profile', 'checks', 'items', 'cats', 'months', 'recur', 'holdings', 'pay', 'skip', 'bankAdj', 'transfers', 'credits', 'startDate',
  'splitFrom', 'ilr', 'rebDis', 'rebHDis', 'autoRules', 'fi', 'seen', 'gsHide', 'xtraSeen', 'split'] as const;
export type Shared = Record<string, unknown>;
type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
/** Compares values, whatever order their keys are in. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isObj(a) || !isObj(b)) return false;
  const k = (o: Obj) => Object.keys(o).filter(x => o[x] !== undefined), A = k(a);
  return A.length === k(b).length && A.every(x => same(a[x], b[x]));
}
export function pick(s: AppState | Shared | null): Shared {
  const o: Shared = {};
  for (const k of SYNCED) { const v = (s as Shared | null)?.[k]; if (v !== undefined) o[k] = v; }
  return JSON.parse(JSON.stringify(o));   // exactly what would be saved, so it compares equal after a round trip
}
type Item = Obj;
/** Entries are told apart by `id`, budgets by their category, `k`. */
const idOf = (x: Item) => String(x.id ?? x.k);
const byId = (x: unknown): x is Item[] => Array.isArray(x) && x.every(y => isObj(y) && (y.id ?? y.k) != null) && new Set(x.map(idOf)).size === x.length;

function mergeList(l: Item[], r: Item[], b: unknown): Item[] {
  const index = (a: unknown) => new Map((byId(a) ? a : []).map(x => [idOf(x), x])), L = index(l), R = index(r), B = index(b), out: Item[] = [];
  for (const id of new Set([...L.keys(), ...R.keys()])) {
    const v = merge(L.get(id), R.get(id), B.get(id));
    if (v !== undefined) out.push(v as Item);
  }
  return out;
}
function merge(l: unknown, r: unknown, b: unknown): unknown {
  if (same(l, b)) return r;
  if (same(r, b)) return l;
  if (l === undefined) return r;   // removed on one side but changed on the other: the change is kept
  if (r === undefined) return l;
  if (byId(l) && byId(r) && l.length + r.length) return mergeList(l, r, b);
  if (isObj(l) && isObj(r)) {
    const o: Obj = {}, B = isObj(b) ? b : {};
    for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) { const v = k === '__proto__' ? undefined : merge(l[k], r[k], B[k]); if (v !== undefined) o[k] = v; }
    return o;
  }
  return l;
}
export function mergeAll(l: Shared, r: Shared, base: Shared | null): Shared {
  const b = base ?? {}, out: Shared = {};
  for (const k of SYNCED) {
    const v = k === 'startDate' ? [l[k], r[k]].filter(Boolean).sort()[0]
      : r[k] === undefined ? l[k]       // an older version that doesn't know this part left it out
      : merge(l[k], r[k], b[k]);
    if (v !== undefined) out[k] = v;
  }
  if (isObj(out.profile) && !same(l.profile, out.profile) && !same(r.profile, out.profile)) totals(out.profile as Profile);
  if (isObj(out.profile) && Array.isArray(out.cats) && !same(l.cats, out.cats) && !same(r.cats, out.cats)) out.profile = { ...out.profile, everyday: (out.cats as Obj[]).reduce((t, c) => t + (Number(c.budget) || 0), 0) };
  return out;
}
/** When both sides changed the lists, the totals the old app reads from are added up again. */
function totals(p: Profile) {
  const add = (L: { amt: unknown }[], per = (_: never) => 1) => L.reduce((t, x) => t + (Number(x.amt) || 0) / per(x as never), 0);
  if (Array.isArray(p.ukItems)) p.bills = add(p.ukItems, (x: UKItem) => +x.every || 1);
  if (Array.isArray(p.indiaItems)) {
    const L = p.indiaItems as IndiaItem[];
    p.indiaOther = p.india = add(L.filter(x => x.kind !== 'invest')); p.sip = add(L.filter(x => x.kind === 'invest'));
  }
  if (p.debts && p.emi != null) p.emi = Object.values(p.debts).reduce((t, x) => t + (Number(x?.emi) || 0), 0);
}

const listOk = (x: unknown) => x == null || (Array.isArray(x) && x.every(isObj));
/** Whether a decrypted copy has a shape Setu can open. */
export function usable(o: unknown): o is Shared {
  if (!isObj(o) || (o.v !== undefined && o.v !== 1) || !(o.profile == null || isObj(o.profile))) return false;
  const p = (o.profile ?? {}) as Obj;
  return [o.items, o.holdings, o.credits, o.recur, o.cats, p.ukItems, p.indiaItems, p.ukDebts].every(listOk) && ((o.items ?? []) as { date: string }[]).every(x => /^\d{4}-\d\d-\d\d$/.test(x.date));
}
export const isEmpty = (o: Shared): boolean => !o.profile && !(o.items as unknown[])?.length && !(o.holdings as unknown[])?.length;
