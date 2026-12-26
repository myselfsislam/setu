import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AppState, Holding, SpendItem } from '../../src/lib/types.ts';
import { addEntries, changeEntry, isaName, payable, removeEntry, usualIsa } from '../../src/lib/wealth/isaLink.ts';
import { isaAllowance } from '../../src/lib/wealth/isa.ts';
import { refreshHoldings } from '../../src/lib/wealth/live.ts';
import { freeze } from './helpers/fixtures.ts';

const T = '2026-12-26';
const H = (o: Partial<Holding>): Holding => ({ id: 'c', name: 'Plum', cty: 'uk', type: 'cashisa', value: 1000, paid: 900, hist: [['2026-12-01', 1000]], contrib: [], ...o });
const S = (holdings: Holding[], o: Partial<AppState> = {}): AppState => freeze({ v: 1, profile: null, checks: {}, cats: null, items: [], holdings, ...o });
const X = (o: Partial<SpendItem> = {}): SpendItem => ({ id: 'x', date: '2026-12-20', cat: 'invest', amt: 200, isa: 'c', created: 1, ...o });
const get = (s: AppState, id = 'c') => s.holdings!.find(h => h.id === id)!;
const nums = (h: Holding) => [h.value, h.paid, h.contrib];

test('add, change and delete move the balance, paid in and the allowance together', () => {
  let s = addEntries(S([H({}), H({ id: 's', type: 'isa', value: 500, paid: 0 })]), [X()], T);
  assert.deepEqual(nums(get(s)), [1200, 1100, [['2026-12-20', 200]]]);
  assert.deepEqual(get(s).hist, [['2026-12-01', 1000], [T, 1200]]);
  assert.equal(isaAllowance(s.holdings!, T).usedCash, 200);
  s = changeEntry(freeze(s), X({ amt: 50, isa: 's' }), T);
  assert.deepEqual(nums(get(s)), [1000, 900, []]);
  assert.deepEqual(nums(get(s, 's')), [550, 0, [['2026-12-20', 50]]], 'an unknown paid in stays unknown');
  s = changeEntry(freeze(s), X({ amt: 50, cat: 'shopping', isa: undefined }), T);
  assert.deepEqual(nums(get(s, 's')), [500, 0, []]);
  s = changeEntry(freeze(s), X({ amt: 0.1 }), T);
  s = removeEntry(freeze(s), 'x', T);
  assert.deepEqual(nums(get(s)), [1000, 900, []]);
  assert.equal(s.items.length, 0);
});
test('a note changes nothing in the ISA, and a new empty ISA starts its paid in', () => {
  const s = addEntries(S([H({ value: 0, paid: 0 })]), [X()], T);
  assert.deepEqual(nums(get(s)).slice(0, 2), [200, 200]);
  assert.equal(changeEntry(s, X({ note: 'hi' }), T).holdings, s.holdings);
});
test('payments removed or marked as a transfer in Wealth, and ISAs that are gone, are respected', () => {
  const s = addEntries(S([H({})]), [X()], T), h = get(s);
  const cut = { ...s, holdings: [{ ...h, contrib: [] }] };
  assert.equal(get(removeEntry(cut, 'x', T)).value, 1200);
  assert.deepEqual(nums(get(changeEntry(cut, X({ amt: 300 }), T))), [1200, 1100, []]);
  const xfer = { ...s, holdings: [{ ...h, contrib: [], isaXfer: h.contrib }] }, up = get(changeEntry(xfer, X({ amt: 300 }), T));
  assert.deepEqual([up.value, up.contrib, up.isaXfer], [1300, [], [['2026-12-20', 300]]]);
  assert.deepEqual(removeEntry({ ...s, holdings: [] }, 'x', T).items, []);
  assert.deepEqual(changeEntry(s, X({ id: 'gone' }), T), s, 'deleted in another tab: nothing is paid in');
});
test('moved to the UK this tax year: logging a payment adds to the used allowance, never replaces it', () => {
  const p = { profile: { moved: '2026-07-26' } }, s0 = S([H({})], p), used = (s: AppState) => isaAllowance(s.holdings!, T, '2026-07-26').used;
  assert.equal(used(s0), 1000);
  const s = addEntries(s0, [X()], T);
  assert.equal(used(s), 1200);
  assert.deepEqual(nums(get(removeEntry(s, 'x', T))), [1000, 900, []]);
});
test('an ISA with a live price gets a purchase, valued at its price', () => {
  const etf = H({ id: 'c', type: 'isa', src: 'etf', code: 'VWRP', value: 0, paid: 0, tx: [], contrib: undefined, hist: [] });
  const px = { px: { 'etf:VWRP': { at: 1, name: 'V', cur: 'GBP', pts: [['2026-12-18', 100], [T, 110]] as [string, number][] } } };
  const s = refreshHoldings(addEntries(S([etf], px), [X({ date: '2026-12-18' })], T), T);
  assert.ok(Math.abs(get(s).value - 220) < 1e-9);
  assert.equal(isaAllowance(s.holdings!, T).used, 200);
  assert.deepEqual([get(refreshHoldings(removeEntry(s, 'x', T), T)).value, get(removeEntry(s, 'x', T)).tx], [0, []]);
});
test('which ISAs are offered and which is chosen first', () => {
  const two = [H({}), H({ id: 's', type: 'isa' })];
  assert.deepEqual([usualIsa(S([H({})])), usualIsa(S(two)), usualIsa(S(two, { items: [X({ isa: 's' })] })), usualIsa(S([H({}), H({ id: 'q', src: 'etf', type: 'isa', sip: { amt: 1, day: 1, start: T } })]))], ['c', '', 's', '']);
  assert.deepEqual(payable(S([H({ type: 'savings' }), H({ id: 'k', src: 'stk', type: 'isa' }), H({ id: 'i', cty: 'in' })])), []);
  assert.deepEqual([isaName(H({})), isaName(H({ provider: 'Trading 212 ISA' })), isaName(H({ name: '', type: 'isa' }))], ['Plum Cash ISA', 'Trading 212 ISA', 'Stocks & Shares ISA']);
});
test('random adds, changes and deletes: each ISA is always its start plus the entries paid into it', () => {
  let r = 7; const rnd = (k: number) => (r = (r * 48271) % 2147483647) % k;
  for (const moved of [undefined, '2026-07-26']) {
    const s0 = S([H({}), H({ id: 's', type: 'isa', value: 500, paid: 500 })], { profile: { moved } });
    let s = s0, id = 0;
    for (let i = 0; i < 3000; i++) {
      const o = { amt: (rnd(9999) + 1) / 100, date: `2026-12-${10 + rnd(15)}`, isa: [undefined, 'c', 's'][rnd(3)], cat: rnd(5) ? 'invest' : 'other' }, at = s.items[rnd(Math.max(1, s.items.length))];
      s = !at || rnd(3) === 0 ? addEntries(s, [X({ ...o, id: 'n' + id++ })], T) : rnd(2) ? changeEntry(s, X({ ...o, id: at.id }), T) : removeEntry(s, at.id, T);
      for (const h of s0.holdings!) {
        const sum = s.items.filter(x => x.cat === 'invest' && x.isa === h.id).reduce((t, x) => t + x.amt, 0), now = get(s, h.id);
        assert.ok(Math.abs(now.value - h.value - sum) < 0.001 && Math.abs(now.paid - h.paid - sum) < 0.001, `step ${i}`);
      }
    }
    while (s.items.length) s = removeEntry(s, s.items[0].id, T);
    for (const h of s0.holdings!) assert.deepEqual(nums(get(s, h.id)), nums(h));
  }
});
