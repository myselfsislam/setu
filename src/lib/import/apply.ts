// Apply a confirmed plan (architecture §7.3 step 9). Pure. Non-INDmoney holdings pass through BY REFERENCE (IND-6).
// SEC-D3: src, rate, cty, type, id and provider are set only here, from literals; parsed rows are never spread into a Holding.
import type { ApplyOptions, AssetClass, DatedAmount, Holding, ImportPlan, ImportRow, PlanItem } from '../types.ts';
import { same } from './plan.ts';

const TYPE_FOR: Readonly<Record<AssetClass, string>> = { in_stock: 'shares', in_mf: 'mf', us_stock: 'shares', in_other: 'other' };
const byDate = (a: DatedAmount, b: DatedAmount) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);

function dropUndefined(h: Holding): Holding {
  const out = {} as Record<string, unknown>;
  for (const [k, v] of Object.entries(h)) if (v !== undefined) out[k] = v;
  return out as unknown as Holding;
}

export function applyImport(holdings: readonly Holding[], plan: ImportPlan, o: ApplyOptions): Holding[] {
  const asOf = (r: ImportRow) => r.asOf ?? plan.asOf;
  const fields = (it: PlanItem) => {
    const r = it.row;
    return {
      name: r.name, value: it.valueInr, paid: it.paidInr, units: r.units, isin: r.isin, sym: r.sym, asOf: asOf(r), rate: 0 as const,
      usd: r.ccy === 'USD' && plan.usd ? { value: r.value, paid: r.invested ?? r.value, rate: plan.usd.rate, at: plan.usd.at } : undefined,
    };
  };
  const upd = new Map<string, PlanItem>();
  for (const it of [...plan.update, ...plan.unchanged]) if (it.existing) upd.set(it.existing.id, it);
  const gone = new Set(plan.remove.map(h => h.id));
  const out: Holding[] = [];
  for (const h of holdings) {
    if (gone.has(h.id)) continue;
    const it = upd.get(h.id);
    if (!it) { out.push(h); continue; } // same object: non-INDmoney holdings stay deep-equal
    const f = fields(it), changed = !same(+h.value || 0, f.value);
    const hist: DatedAmount[] = changed
      ? [...(h.hist ?? []).filter(x => x[0] !== f.asOf), [f.asOf, f.value] as DatedAmount].sort(byDate)
      : h.hist ?? [[f.asOf, f.value]];
    out.push(dropUndefined({ ...h, ...f, hist }));
  }
  for (const it of [...plan.add, ...plan.overlap.filter(x => o.includeOverlap.has(x.xid))]) {
    const f = fields(it);
    out.push(dropUndefined({
      id: o.newId(), cty: 'in', type: TYPE_FOR[it.row.ac], src: 'indmoney', provider: 'INDmoney', ac: it.row.ac, xid: it.xid,
      ...f, hist: [[f.asOf, f.value]],
    }));
  }
  return out;
}
