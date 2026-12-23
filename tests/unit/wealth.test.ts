import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Holding } from '../../src/lib/types.ts';
import { londonToday, taxYearOf } from '../../src/lib/wealth/taxYear.ts';
import { ISA_RULES, rulesFor } from '../../src/lib/wealth/isaRules.ts';
import { isaAllowance, isaReturn, validateContribution, validateIsaFields } from '../../src/lib/wealth/isa.ts';
import {
  IsaInputError, addContribution, createIsa, editContribution, removeContribution, setContributionKind, setIsaFields,
} from '../../src/lib/wealth/isaWrite.ts';
import { deleteHolding, removeIndmoney } from '../../src/lib/wealth/holdings.ts';
import { netWorth, normalise } from '../../src/lib/wealth/networth.ts';
import { F1, F2, TODAY, cashIsa, freeze, gbp, inrCompact, snsIsa } from './helpers/fixtures.ts';

const code = (c: string, index?: number) => (e: unknown) => e instanceof IsaInputError && e.code === c && (index === undefined || e.index === index);

test('Europe/London tax-year boundaries incl. BST', () => {
  assert.equal(londonToday(new Date('2027-04-06T10:00:00+01:00')), '2027-04-06');
  assert.equal(londonToday(new Date('2027-04-05T23:30:00Z')), '2027-04-06'); // 00:30 BST
  assert.equal(londonToday(new Date('2026-12-12T23:59:00Z')), '2026-12-12'); // GMT
  assert.deepEqual(taxYearOf('2026-04-05'), { label: '2025-26', start: '2025-04-06', end: '2026-04-05' });
  assert.deepEqual(taxYearOf('2026-04-06'), { label: '2026-27', start: '2026-04-06', end: '2027-04-05' });
  assert.deepEqual(taxYearOf('2099-12-31').label, '2099-00');
});
test('ISA-4 rules table: data only, £20k through 2027-28, unknown year flagged, no literal 12000 in src', () => {
  for (const y of ['2024-25', '2025-26', '2026-27', '2027-28']) assert.deepEqual(ISA_RULES[y], { overall: 20_000, cashCap: null, confirmed: true });
  assert.deepEqual(rulesFor('2028-29'), { overall: 20_000, cashCap: null, confirmed: false });
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
  const src = fileURLToPath(new URL('../../src', import.meta.url));
  const hits = walk(src).filter(f => /12000|12_000|12,000/.test(readFileSync(f, 'utf8')));
  assert.deepEqual(hits, []);
});
test('ISA-2 used £15,000 of £20,000, £5,000 left until 5 Apr 2027', () => {
  const a = isaAllowance(F2(), TODAY);
  assert.deepEqual([a.used, a.usedCash, a.usedSns, a.left, a.over, a.rules.overall, a.year.end], [15000, 3000, 12000, 5000, 0, 20000, '2027-04-05']);
});
test('ISA-2: legacy tx purchases count; isaXfer never; entries outside the tax year (both ends) do not', () => {
  const h: Holding = { id: 'x', name: 'x', cty: 'uk', type: 'isa', value: 1, paid: 1, src: 'etf',
    tx: [{ d: '2026-07-01', amt: 700 }, { d: '2027-04-06', amt: 999 }], contrib: [['2026-04-05', 50]], isaXfer: [['2026-07-01', 5000]] };
  assert.equal(isaAllowance([h], TODAY).used, 700);
  assert.equal(isaAllowance([{ ...h, cty: 'in' }], TODAY).used, 0); // only UK ISAs
});
test('ISA-3 +£6,000 S&S -> used £21,000, over by £1,000 (not blocked)', () => {
  const H = F2().map(h => (h.id === 's1' ? addContribution(h, TODAY, 6000, false, TODAY) : h));
  const a = isaAllowance(H, TODAY);
  assert.deepEqual([a.used, a.over, a.left], [21000, 1000, 0]);
});
test('ISA-4 2027-28: £20,000, used £0, until 5 Apr 2028; unknown year flagged', () => {
  const a = isaAllowance(F2(), londonToday(new Date('2027-04-06T10:00:00+01:00')));
  assert.deepEqual([a.year.label, a.rules.overall, a.used, a.year.end, a.rules.confirmed], ['2027-28', 20000, 0, '2028-04-05', true]);
  assert.equal(isaAllowance(F2(), '2029-01-01').rules.confirmed, false);
});
test('ISA-5 £4,000 transfer -> used stays £15,000; balance + paid move by default', () => {
  const H = F2().map(h => (h.id === 'c1' ? addContribution(h, TODAY, 4000, true, TODAY) : h));
  const c = H.find(h => h.id === 'c1')!;
  assert.equal(isaAllowance(H, TODAY).used, 15000);
  assert.deepEqual([c.value, c.paid, c.isaXfer], [12000, 12000, [[TODAY, 4000]]]);
  assert.equal(isaReturn(c)!.gain, 0);
});
test('ISA-6 returns; paid is the only basis (no Σcontrib fallback)', () => {
  assert.deepEqual(isaReturn(snsIsa()), { basis: 12000, gain: 0, pct: 0 });
  assert.deepEqual(isaReturn(cashIsa()), { basis: 8000, gain: 0, pct: 0 });
  const r = isaReturn({ ...snsIsa(), value: 13200 })!;
  assert.equal(r.gain, 1200); assert.equal(r.pct.toFixed(1), '10.0');
  assert.equal(isaReturn({ ...snsIsa(), paid: 0 }), null);
});
test('ISA-1b createIsa keeps the typed balance; blank Total paid in -> paid 0, no return (ADR-005)', () => {
  const input = { provider: 'Plum', type: 'cashisa' as const, value: 8000, totalPaidIn: null, aer: 4.5,
    contrib: [['2026-09-01', 3000], ['2026-05-01', 5000]] as [string, number][], isaXfer: [] };
  const c = createIsa(input, TODAY, 'n1');
  assert.deepEqual([c.value, c.paid, c.cty, c.type, c.aer, c.provider, c.name], [8000, 0, 'uk', 'cashisa', 4.5, 'Plum', 'Plum Cash ISA']);
  assert.equal(c.rate, undefined);
  assert.deepEqual(c.contrib, [['2026-05-01', 5000], ['2026-09-01', 3000]]);
  assert.deepEqual(c.hist, [[TODAY, 8000]]);
  assert.equal(netWorth([c], 120).gbp, 8000);
  assert.equal(isaAllowance([c], TODAY).used, 8000);
  assert.equal(isaReturn(c), null);
  const c2 = createIsa({ ...input, totalPaidIn: 8000 }, TODAY, 'n2');
  assert.deepEqual([c2.paid, isaReturn(c2)], [8000, { basis: 8000, gain: 0, pct: 0 }]);
  for (const t of [undefined, NaN, -1]) assert.equal(createIsa({ ...input, totalPaidIn: t }, TODAY, 'n').paid, 0);
  assert.equal(createIsa({ ...input, type: 'isa', aer: 4.5 }, TODAY, 'n6').aer, undefined);
  assert.equal(createIsa({ ...input, aer: 150 }, TODAY, 'n7').aer, undefined);
  assert.throws(() => createIsa({ ...input, value: NaN }, TODAY, 'x'), code('value'));
  assert.throws(() => createIsa({ ...input, contrib: [['2026-05-01', 0]] }, TODAY, 'x'), code('amount', 0));
  assert.throws(() => createIsa({ ...input, value: 2e11 }, TODAY, 'x'), code('value'));
});
test('ISA-6b S&S value 12,000, paid 0, one £2,000 payment -> null return, never +500%', () => {
  const h: Holding = { id: 's9', name: 'S&S', cty: 'uk', type: 'isa', value: 12000, paid: 0, contrib: [['2026-06-01', 2000]] };
  assert.equal(isaReturn(h), null);
  assert.equal(isaReturn({ ...h, paid: -5 }), null);
  assert.equal(isaReturn({ ...h, paid: '' as unknown as number }), null);
});
test('ISA-7b corrections with moveValue:false leave value/paid/hist; a new payment with the default moves them', () => {
  const c = freeze(cashIsa()), base = isaAllowance(F2(), TODAY).used;
  const swap = (h: Holding) => F2().map(x => (x.id === 'c1' ? h : x));
  const rm = removeContribution(c, 'contrib', 1, TODAY, { moveValue: false });
  assert.deepEqual([rm.value, rm.paid, rm.hist, rm.contrib], [8000, 8000, c.hist, [['2026-04-05', 5000]]]);
  assert.equal(isaAllowance(swap(rm), TODAY).used, base - 3000);
  const ed = editContribution(c, 'contrib', 1, ['2026-04-06', 2500], TODAY, { moveValue: false });
  assert.deepEqual([ed.value, ed.paid, ed.hist], [8000, 8000, c.hist]);
  assert.equal(isaAllowance(swap(ed), TODAY).used, base - 500);
  const ad = addContribution(c, TODAY, 1000, false, TODAY);
  assert.deepEqual([ad.value, ad.paid, ad.hist], [9000, 9000, [['2026-04-06', 8000], [TODAY, 9000]]]);
  assert.equal(isaAllowance(swap(ad), TODAY).used, base + 1000);
});
test('ADR-005 rule 1: moveValue semantics, stored-index addressing, typed errors', () => {
  const c: Holding = { ...cashIsa(), hist: undefined };
  const a0 = addContribution(c, TODAY, 1000, false, TODAY, { moveValue: false });
  assert.deepEqual([a0.value, a0.paid, a0.hist, a0.contrib!.length], [8000, 8000, undefined, 3]);
  const e1 = editContribution(c, 'contrib', 1, ['2026-04-06', 2500], TODAY);
  assert.deepEqual([e1.value, e1.paid, e1.hist], [7500, 7500, [[TODAY, 7500]]]);
  const r1 = removeContribution(c, 'contrib', 0, TODAY, { moveValue: true });
  assert.deepEqual([r1.value, r1.paid, r1.contrib], [3000, 3000, [['2026-04-06', 3000]]]);
  const e2 = editContribution(c, 'contrib', 1, ['2026-04-07', 3000], TODAY);
  assert.deepEqual([e2.value, e2.hist], [8000, undefined]);
  const x = addContribution(c, TODAY, 4000, true, TODAY, { moveValue: false });
  assert.deepEqual([x.value, x.isaXfer, isaAllowance([x], TODAY).used], [8000, [[TODAY, 4000]], 3000]);
  const legacy: Holding = { ...c, contrib: [['2026-09-01', 100], ['2026-05-01', 200]] };
  assert.deepEqual(removeContribution(legacy, 'contrib', 0, TODAY, { moveValue: false }).contrib, [['2026-05-01', 200]]);
  assert.throws(() => removeContribution(c, 'contrib', 5, TODAY), code('index'));
  assert.throws(() => removeContribution(c, 'isaXfer', 0, TODAY), code('index'));
  assert.throws(() => addContribution(c, '1999-01-01', 5, false, TODAY), code('date'));
  assert.throws(() => editContribution(c, 'contrib', 0, [TODAY, -1], TODAY), code('amount'));
});
test('ISA-9 / SEC-D5 validation', () => {
  assert.equal(validateContribution(TODAY, -5, TODAY), 'amount');
  assert.equal(validateContribution(TODAY, NaN, TODAY), 'amount');
  assert.equal(validateContribution(TODAY, 1_000_000, TODAY), null);
  assert.equal(validateContribution(TODAY, 1_000_001, TODAY), 'amount');
  assert.equal(validateContribution('1999-12-31', 5, TODAY), 'date');
  assert.equal(validateContribution('2027-12-13', 5, TODAY), 'date');
  assert.equal(validateContribution('2027-12-12', 5, TODAY), null);
  assert.equal(validateContribution('12/12/2026', 5, TODAY), 'date');
});
test('Q11 ISA-6: setIsaFields value 13,200 -> +£1,200 (+10.0%), payments untouched, input not mutated', () => {
  const h = freeze(snsIsa()), out = setIsaFields(h, { value: 13_200 }, TODAY);
  assert.deepEqual(isaReturn(out), { basis: 12_000, gain: 1_200, pct: 10 });
  assert.deepEqual(out.hist, [['2026-11-01', 12000], [TODAY, 13_200]]);
  assert.deepEqual(out.contrib, h.contrib);
  assert.equal(isaAllowance([cashIsa(), out], TODAY).used, 15_000);
});
test('Q11 ISA-7: balance + AER; same value twice adds no hist point; today point replaced; never writes rate', () => {
  const a = setIsaFields(cashIsa(), { value: 8_200, aer: 4.5 }, TODAY);
  assert.deepEqual([a.value, a.aer, a.rate], [8_200, 4.5, undefined]);
  assert.deepEqual(setIsaFields(a, { value: 8_200 }, TODAY).hist, a.hist);
  assert.deepEqual(setIsaFields(a, { value: 8_300 }, TODAY).hist, [['2026-04-06', 8000], [TODAY, 8_300]]);
});
test('Q11: Total paid in blank -> null return; AER on S&S ignored; null clears AER; validate codes', () => {
  assert.equal(isaReturn(setIsaFields(snsIsa(), { totalPaidIn: null }, TODAY)), null);
  assert.equal(setIsaFields(snsIsa(), { aer: 4 }, TODAY).aer, undefined);
  assert.equal('aer' in setIsaFields({ ...cashIsa(), aer: 4 }, { aer: null }, TODAY), false);
  assert.equal(validateIsaFields({ value: -1 }), 'value'); assert.equal(validateIsaFields({ value: 1e12 }), 'value');
  assert.equal(validateIsaFields({ totalPaidIn: -5 }), 'paid'); assert.equal(validateIsaFields({ aer: 101 }), 'aer');
  assert.equal(validateIsaFields({ value: 0, totalPaidIn: null, aer: null }), null);
  assert.throws(() => setIsaFields(cashIsa(), { value: Infinity }, TODAY), code('value'));
});
test('Q11/Q4: default name follows provider; custom name kept; provider sanitised (SEC-D4)', () => {
  const a = setIsaFields(cashIsa(), { provider: ' Chip‮ ' }, TODAY);
  assert.deepEqual([a.provider, a.name], ['Chip', 'Chip Cash ISA']);
  assert.equal(setIsaFields({ ...cashIsa(), name: 'Rainy day' }, { provider: 'Chip' }, TODAY).name, 'Rainy day');
  assert.equal(setIsaFields(cashIsa(), { name: '' }, TODAY).name, 'Plum Cash ISA');
});
test('Q11: setContributionKind moves allowance only; value, paid, hist identical; reversible', () => {
  const h = freeze(cashIsa());
  const x = setContributionKind(h, 'contrib', 1, 'isaXfer');
  assert.deepEqual([x.contrib, x.isaXfer, x.value, x.paid, x.hist], [[['2026-04-05', 5000]], [['2026-04-06', 3000]], 8000, 8000, h.hist]);
  assert.equal(isaAllowance([x, snsIsa()], TODAY).used, 12_000);
  const back = setContributionKind(x, 'isaXfer', 0, 'contrib');
  assert.deepEqual([back.contrib, back.isaXfer], [h.contrib, []]);
  assert.deepEqual(setContributionKind(h, 'contrib', 0, 'contrib'), h);
  assert.throws(() => setContributionKind(h, 'isaXfer', 0, 'contrib'), code('index'));
});
test('Q2: deleteHolding and removeIndmoney are pure; untouched holdings pass by reference', () => {
  const H = F2(), d = deleteHolding(H, 'c1');
  assert.equal(d.removed?.id, 'c1'); assert.equal(netWorth(d.holdings, 120).gbp, netWorth(H, 120).gbp - 8000);
  assert.ok(d.holdings.every(h => H.includes(h)));
  assert.equal(deleteHolding(H, 'nope').removed, null);
  const r = removeIndmoney(H);
  assert.deepEqual([r.removed, r.holdings.map(h => h.id)], [3, ['c1', 's1']]); assert.equal(r.holdings[0], H[3]);
});
test('NW-1/NW-2 hero £58,333 / ₹70.0 L and both breakdowns sum to the hero', () => {
  const w = netWorth(F2(), 120);
  assert.equal(gbp(w.gbp), '£58,333'); assert.equal(inrCompact(w.inr), '₹70.0 L'); assert.equal(Math.round(w.inr), 7_000_000);
  assert.equal(gbp(w.bySource.indmoney), '£38,333'); assert.equal(inrCompact(w.bySource.indmoney * 120), '₹46.0 L');
  assert.equal(w.bySource.isa, 20000); assert.ok(Math.abs(w.bySource.other) < 1e-6);
  assert.equal(gbp(w.byCountry.in), '£38,333'); assert.equal(w.byCountry.uk, 20000);
  assert.ok(Math.abs(w.bySource.indmoney + w.bySource.isa + w.bySource.other - w.gbp) < 1e-6);
  assert.ok(Math.abs(w.byCountry.in + w.byCountry.uk - w.gbp) < 1e-6);
});
test('NW-3 F1 total = ukVal + inVal/fx exactly (formula unchanged from main Wealth.svelte)', () => {
  assert.equal(netWorth(F1(), 120).gbp, 15000 + 1_300_000 / 120);
  // main normalisation: junk entries dropped, cty defaults to uk, value coerced
  const junk = [null, 5, { id: 'q', value: '100', paid: 'x' }] as unknown;
  assert.deepEqual(normalise(junk).map(h => [h.cty, h.value, h.paid]), [['uk', 100, 0]]);
  assert.equal(netWorth(junk, 0).fx, 1);
});

test('moved to the UK this tax year: an ISA with nothing listed counts its balance; listing a payment or transfer replaces it', () => {
  const h = (o: Partial<Holding>) => ({ id: 'x', name: 'P', cty: 'uk', type: 'cashisa', value: 390, paid: 0, hist: [], ...o }) as Holding;
  const used = (H: Holding[], moved?: string) => isaAllowance(H, '2026-12-23', moved).used, both = [h({}), h({ id: 'y', type: 'isa', value: 200, contrib: [] })];
  assert.equal(used(both, '2026-07-26'), 590);
  assert.deepEqual([used(both), used(both, ''), used(both, '2025-01-10'), used(both, '2026-04-05')], [0, 0, 0, 0], 'the money may be from an earlier year');
  assert.equal(used([h({ contrib: [['2026-12-01', 100]] })], '2026-07-26'), 100);
  assert.equal(used([h({ isaXfer: [['2026-12-01', 390]] })], '2026-07-26'), 0);
  assert.equal(isaAllowance(both, '2027-04-06', '2026-07-26').used, 0, 'the next tax year starts at nothing');
});
