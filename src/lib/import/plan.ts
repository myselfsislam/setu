// Import plan (architecture §7.3 steps 6-8). Pure and idempotent: nothing is written here.
import type { FxQuote, Holding, ImportPlan, ImportRow, ParseResult, PlanItem, SkippedRow } from '../types.ts';
import { normalise } from '../wealth/networth.ts';

const normName = (s: string) =>
  s.toLowerCase().replace(/\b(direct|regular|plan|growth|option|fund|ltd|limited|inc)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
/** Stable import identity: `${ac}:${ISIN | 'S:'+SYMBOL | 'N:'+normalised name}`. */
export const xidOf = (r: ImportRow): string => `${r.ac}:${r.isin ? r.isin : r.sym ? 'S:' + r.sym : 'N:' + normName(r.name)}`;
export const same = (a: number, b: number): boolean => Math.abs(a - b) < 0.005;

export function planImport(existingRaw: readonly Holding[], parsed: ParseResult, fx: FxQuote, today: string,
  resolvedIsins: ReadonlyMap<string, string> = new Map()): ImportPlan {
  const existing = normalise(existingRaw);
  const mine = new Map<string, Holding>();
  for (const h of existing) if (h.src === 'indmoney' && h.xid) mine.set(h.xid, h);
  const byIsin = new Map<string, Holding>(), resolved = new Set<string>();
  const bySym = new Map<string, Holding>(); // legacy live NSE stocks: src 'stk', code = NSE symbol, no ISIN
  for (const h of existing) {
    if (h.src === 'indmoney' || h.cty !== 'in') continue;
    if (h.isin) byIsin.set(h.isin, h);
    if (h.src === 'stk' && h.code) bySym.set(String(h.code).toUpperCase(), h);
  }
  for (const [isin, id] of resolvedIsins) {
    const h = existing.find(x => x.id === id);
    if (h && !byIsin.has(isin)) { byIsin.set(isin, h); resolved.add(isin); }
  }
  // Rows with the same identity are summed (legacy summed folios per ISIN).
  const agg = new Map<string, ImportRow>(), skipped: SkippedRow[] = [...parsed.skipped];
  for (const r of parsed.rows) {
    const k = xidOf(r), o = agg.get(k);
    if (!o) agg.set(k, { ...r });
    else {
      o.value += r.value;
      if (r.invested !== undefined || o.invested !== undefined) o.invested = (o.invested ?? 0) + (r.invested ?? 0);
      if (r.units !== undefined) o.units = (o.units ?? 0) + r.units;
    }
  }
  const plan: ImportPlan = {
    asOf: parsed.asOf ?? today, covered: [...parsed.classes],
    add: [], update: [], unchanged: [], remove: [], overlap: [], skipped,
    totals: { in_stock: 0, in_mf: 0, us_stock: 0, in_other: 0 }, totalInr: 0, usd: null,
  };
  for (const [xid, row] of agg) {
    let k = 1;
    if (row.ccy === 'USD') {
      if (!fx.usdInr) { skipped.push({ line: row.line, reason: 'usd-no-rate', label: row.name }); continue; }
      k = fx.usdInr;
      plan.usd = { rate: fx.usdInr, at: fx.usdAt ?? today, source: fx.usdSource ?? 'default' };
    }
    const valueInr = row.value * k, paidInr = (row.invested ?? row.value) * k;
    const ex = mine.get(xid), item: PlanItem = { row, xid, valueInr, paidInr, existing: ex };
    if (ex) {
      const unchanged = same(ex.value, valueInr) && same(ex.paid, paidInr) && (row.units === undefined || same(ex.units ?? NaN, row.units));
      (unchanged ? plan.unchanged : plan.update).push(item);
    } else if (row.isin && byIsin.has(row.isin)) {
      plan.overlap.push({ ...item, overlapWith: byIsin.get(row.isin), overlapBy: resolved.has(row.isin) ? 'resolved' : 'isin' });
    } else if (row.ac === 'in_stock' && row.sym && bySym.has(row.sym)) {
      plan.overlap.push({ ...item, overlapWith: bySym.get(row.sym), overlapBy: 'symbol' });
    } else plan.add.push(item);
  }
  // Remove only INDmoney holdings of a class this file covers (an MF-only file never removes stocks).
  plan.remove = [...mine.values()].filter(h => h.ac && plan.covered.includes(h.ac) && !agg.has(h.xid!));
  for (const it of [...plan.add, ...plan.update, ...plan.unchanged]) {
    plan.totals[it.row.ac] += it.valueInr;
    plan.totalInr += it.valueInr;
  }
  return plan;
}
