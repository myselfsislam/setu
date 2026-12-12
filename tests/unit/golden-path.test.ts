// Golden path, headless (the same calls the Wealth UI makes, in order): an INDmoney statement file is read on device,
// planned, committed through the strict store path with an Undo token, two ISAs are created, and the combined net
// worth in £ and ₹ includes INDmoney + both ISAs + existing holdings (board success metric, guardrail c).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AppState, Holding } from '../../src/lib/types.ts';
import { readStatement, planImport, applyImport } from '../../src/lib/import/index.ts';
import { ensureUsdInr } from '../../src/lib/fx.ts';
import { createStateCore, type StorageLike } from '../../src/lib/storeModel.ts';
import { createIsa } from '../../src/lib/wealth/isaWrite.ts';
import { isaAllowance, isaReturn } from '../../src/lib/wealth/isa.ts';
import { netWorth } from '../../src/lib/wealth/networth.ts';
import { CSV1, F1, TODAY, gbp, inrCompact } from './helpers/fixtures.ts';

class Mem implements StorageLike {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  get length() { return this.m.size; }
}

test('golden path: import INDmoney statement + add Cash ISA and S&S ISA -> combined net worth in £ and ₹', async () => {
  const ls = new Mem();
  ls.setItem('setu-v1', JSON.stringify({ v: 1, profile: { name: 'Owner' }, checks: {}, items: [], cats: null, holdings: F1() }));
  const store = createStateCore<AppState>(ls, () => ({ v: 1, profile: null, checks: {}, items: [], cats: null }));
  const before = ls.getItem('setu-v1');

  // 1. Owner picks the statement file; it is read on device.
  const blob = new Blob([CSV1], { type: 'text/csv' });
  const parsed = await readStatement({ name: 'INDmoney_holdings.csv', type: 'text/csv', size: blob.size, arrayBuffer: () => blob.arrayBuffer() });
  // 2. A USD-only row needs USD->INR: fetched lazily (mocked network, cached on device).
  const usd = await ensureUsdInr(undefined, { ls, today: TODAY,
    fetch: (async () => ({ ok: true, json: async () => ({ rates: { INR: 85 }, date: TODAY }) })) as unknown as typeof fetch });
  assert.ok(usd);
  const fx = { gbpInr: 120, gbpAt: TODAY, gbpSource: 'live' as const, usdInr: usd.rate, usdAt: usd.at, usdSource: usd.source };
  // 3. Preview: nothing saved yet.
  const plan = planImport(store.state.holdings ?? [], parsed, fx, TODAY);
  assert.deepEqual([plan.add.length, plan.overlap.length, plan.skipped.length], [5, 1, 2]);
  assert.equal(ls.getItem('setu-v1'), before);
  // 4. Confirm: strict commit with an Undo token.
  let id = 0;
  const c = store.commitUndoable(s => ({ ...s, holdings: applyImport(s.holdings ?? [], plan, { includeOverlap: new Set(), today: TODAY, newId: () => 'imp' + ++id }) }));
  assert.ok(c.ok);
  // 5. Add the two ISAs through the only create path.
  const cash = createIsa({ provider: 'Plum', type: 'cashisa', value: 8000, totalPaidIn: 8000, aer: 4.5, contrib: [['2026-04-06', 3000]], isaXfer: [] }, TODAY, 'isa-c');
  const sns = createIsa({ provider: 'Plum', type: 'isa', value: 13200, totalPaidIn: 12000, contrib: [['2026-06-01', 10000], ['2026-11-01', 2000]], isaXfer: [] }, TODAY, 'isa-s');
  assert.ok(store.tryUpdate(s => ({ ...s, holdings: [...(s.holdings ?? []), cash, sns] })).ok);

  // 6. Wealth: one source for every total.
  const saved = JSON.parse(ls.getItem('setu-v1')!) as AppState;
  assert.deepEqual(saved.profile, { name: 'Owner' });                         // other keys untouched
  const H = saved.holdings as Holding[];
  const w = netWorth(H, fx.gbpInr);
  const indInr = 250000 + 180000 + 85000 + 12000 + 1500;                      // 4 INE stocks + AAPL $1,000 @ 85
  assert.equal(w.bySource.indmoney, indInr / 120);
  assert.equal(w.bySource.isa, 15000 + 8000 + 13200);                         // legacy Vanguard ISA + Cash ISA + S&S ISA
  assert.equal(w.gbp, (15000 + 8000 + 13200) + (500000 + 800000 + indInr) / 120);
  assert.ok(Math.abs(w.bySource.indmoney + w.bySource.isa + w.bySource.other - w.gbp) < 1e-6);
  assert.equal(gbp(w.gbp), '£51,438');
  assert.equal(inrCompact(w.inr), '₹61.7 L');
  const a = isaAllowance(H, TODAY);
  assert.deepEqual([a.used, a.left], [15000, 5000]);
  assert.deepEqual(isaReturn(H.find(h => h.id === 'isa-s')!), { basis: 12000, gain: 1200, pct: 10 });

  // 7. Re-import the same statement: idempotent.
  const again = planImport(H, await readStatement({ name: 'x.csv', type: 'text/csv', size: blob.size, arrayBuffer: () => blob.arrayBuffer() }), fx, TODAY);
  assert.deepEqual([again.add.length, again.update.length, again.unchanged.length, again.remove.length], [0, 0, 5, 0]);
  // 8. Undo of the import is refused once something else (the ISA save) wrote: no silent loss.
  assert.deepEqual(store.undo(c.token), { ok: false, reason: 'changed' });
});
