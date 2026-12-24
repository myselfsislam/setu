import { test } from 'node:test';
import assert from 'node:assert/strict';
import { balance, billsFor, commitments, monthKey, repriceTicks, shiftKey, togglePaid } from '../../src/lib/daily.ts';
import { billFrom, creditsIn, earlyCarry, freeLoans, indiaOf, movedCarry, removeBill, removeLoan, saveBill, saveBudgets, saveCredit, saveDebt, saveIndia, saveLoan, saveMonth, spendingCsv } from '../../src/lib/moneyEdit.ts';
import { loansOf } from '../../src/lib/loans.ts';
import { upgrade } from '../../src/lib/upgrade.ts';
import { scaleBudgets } from '../../src/lib/categories.ts';
import { addFundPrices, addMoney, addPurchase, addStockPrices, editHolding, monthlyDates, refreshHoldings, valueLive } from '../../src/lib/wealth/live.ts';
import type { AppState, Holding, Profile } from '../../src/lib/types.ts';
import { freeze } from './helpers/fixtures.ts';

const T = '2026-12-19';
const st = (profile: Profile | null, o: Partial<AppState> = {}): AppState => freeze({ v: 1, profile, checks: {}, items: [], cats: null, ...o });
const due = (s: AppState) => Object.fromEntries(commitments(s.profile!).map(c => [c.key, c.amt]));

test('the first loan added to an older set-up keeps its India payments, its old EMI and their names', () => {
  const oldest = st({ india: 20000 });
  assert.deepEqual(due(oldest), { 'item:family': 20000 });
  const a = saveLoan(oldest, 'home', { name: 'Flat', bal: 5e6, emi: 45000, src: 'uk', day: 7 });
  assert.deepEqual(due(a), { 'debt:home': 45000, 'item:family': 20000 });
  assert.equal(a.profile!.emi, 45000); assert.equal((a.profile as Record<string, unknown>).otherLoanBal, 5e6);
  const oneTotal = st({ emi: 15000, plBal: 90000, indiaOther: 8000, sip: 3000 });
  const b = saveLoan(oneTotal, 'card', { bal: 1000, emi: 500 });
  assert.deepEqual(due(b), { 'debt:card': 500, 'debt:personal': 15000, 'item:family': 8000, 'item:sip': 3000 });
  assert.equal(b.profile!.emi, 15500);
  assert.deepEqual(freeLoans(b.profile!), ['car', 'home', 'unsecured']);
  assert.deepEqual(due(removeLoan(b, 'card')), due(oneTotal));
  assert.equal(saveLoan(b, '__proto__', { bal: 1 }), b);
});

test('the oldest set-ups had one debt, a card or a loan: it is shown and survives adding a loan', () => {
  for (const [debt, k] of [['card', 'card'], ['loan', 'personal']]) {
    const s = st({ india: 20000, debt, debtINR: 150000 } as Profile), a = saveLoan(s, 'home', { bal: 1e6, emi: 9000 });
    assert.equal(loansOf(s.profile!)[k].bal, 150000); assert.equal(a.profile!.debts![k].bal, 150000);
    assert.equal(debt === 'card' ? a.profile!.cardBal : a.profile!.plBal, 150000);
  }
  assert.equal(loansOf({ emi: 0, debt: 'card', debtINR: 5 } as Profile).card.bal, 0, 'already brought up to date by the old app');
});
test('older investments: totals become a list, and a missing id or country is repaired, once', () => {
  const s = { v: 1, profile: { invested: 400000, savedUK: 5000 }, checks: {}, cats: null, items: [], startDate: '2026-01-01' } as unknown as AppState;
  assert.equal(upgrade(s), true); assert.deepEqual(s.holdings!.map(h => [h.name, h.cty, h.type, h.value, h.paid, h.hist]), [['Mutual funds and shares', 'in', 'mf', 400000, 400000, [['2026-01-01', 400000]]], ['UK savings', 'uk', 'savings', 5000, 5000, [['2026-01-01', 5000]]]]);
  assert.equal(upgrade(s), false);
  const b = { v: 1, profile: {}, checks: {}, cats: null, items: [], holdings: [{ name: 'X', type: 'pension', value: 1 }, null] } as unknown as AppState;
  assert.equal(upgrade(b), true); assert.ok(b.holdings![0].id); assert.equal(b.holdings![0].cty, 'uk'); assert.equal(upgrade(b), false);
  const none = { v: 1, profile: {}, checks: {}, cats: null, items: [] } as unknown as AppState; assert.equal(upgrade(none), false); assert.equal(none.holdings, undefined);
});

test('changing one payment keeps the rest, unknown fields, and the totals the old app reads', () => {
  const s = st({ emi: 0, indiaItems: [{ id: 'p', name: 'Parents', amt: 10000, kind: 'cost', from: '2026-03', day: 2 }, { id: 'q', name: 'SIP', amt: 5000, kind: 'invest' }] });
  const a = saveIndia(s, { id: 'p', name: 'Mum', amt: 12000, kind: 'cost', src: 'in', day: 3 });
  assert.deepEqual(indiaOf(a.profile!)[0], { id: 'p', name: 'Mum', amt: 12000, kind: 'cost', from: '2026-03', day: 3, src: 'in' });
  assert.deepEqual([a.profile!.indiaOther, a.profile!.sip], [12000, 5000]);
  const d = saveDebt(a, { id: 'z', type: 'card', name: 'Amex', bal: 900, pay: 50, day: 40, rate: 22 });
  assert.equal(due(d)['ukd:z'], 50); assert.equal(d.profile!.ukDebts![0].day, 31);
});

test('bills: the yearly total is spread, and the start only moves when the month does', () => {
  const s = st({ bills: 300 }), car = { id: 'c', name: 'Car', amt: 600, day: 3, every: 12 as const, from: '2026-03' };
  const a = saveBill(s, car);
  assert.deepEqual(due(a), { 'uk:bills': 300, 'uk:c': 600 }); assert.equal(a.profile!.bills, 350);
  assert.equal(billFrom(a, car, 12, 3, '2027-03'), '2026-03');
  assert.equal(billFrom(a, car, 12, 3, '2027-04'), '2027-04');
  assert.equal(billFrom(a, car, 1, 3, ''), '');
  assert.deepEqual(due(removeBill(a, 'bills')), { 'uk:c': 600 });
});

const uk = (id: string, amt: number, day: number) => ({ id, name: id, amt, day, every: 1 as const, from: '' });
test('changing a bill already ticked as paid shows the new amount this month; earlier months and other ticks stay', () => {
  const pay = { '2026-11': { 'uk:elec': { st: 'paid', amt: 54 } }, '2026-12': { 'uk:elec': { st: 'paid', amt: 54 }, 'uk:gas': { st: 'paid', amt: 28 }, rent: { st: 'unpaid' } } } as unknown as AppState['pay'];
  const s = st({ rent: 1000, ukItems: [uk('elec', 54, 5), uk('gas', 30, 5)] }, { pay });
  const edited = { ...s, profile: { ...s.profile!, rent: 1100, ukItems: [uk('elec', 37, 5), uk('gas', 30, 5)] } };
  const amts = (x: AppState, k: string) => Object.fromEntries(billsFor(x, k, 125, T).map(b => [b.name, b.amtGBP]));
  const a = repriceTicks(edited, s.profile, T);
  assert.deepEqual(amts(a, '2026-12'), { elec: 37, gas: 28, Rent: 1100 });
  assert.equal(amts(a, '2026-11').elec, 54);
  assert.equal(billsFor(a, '2026-12', 125, T).find(b => b.key === 'rent')!.paid, false);
  // Pay day 25: on 19 December the month is still November's
  const p = { ...edited, profile: { ...edited.profile, payday: 25 } };
  assert.equal(amts(repriceTicks(p, s.profile, T), '2026-11').elec, 37);
  assert.deepEqual(repriceTicks({ ...edited, pay: undefined }, s.profile, T).pay, {}, 'no ticks and no earlier months: nothing written');
  // A loan removed and added again uses the same key, so its old tick must not bring the old amount back
  const loan = st({ debts: { car: { emi: 9000, bal: 1 } } } as Profile, { pay: { '2026-12': { 'debt:car': { st: 'paid', amt: 9000 } } } as unknown as AppState['pay'] });
  const gone = repriceTicks(removeLoan(loan, 'car'), loan.profile, T), back = repriceTicks(saveLoan(gone, 'car', { bal: 1, emi: 7000 }), gone.profile, T);
  assert.equal(billsFor(back, '2026-12', 125, T)[0].amt, 7000);
});

test('a price change counts from the month it is made: earlier months keep the old amount, even if never ticked by hand', () => {
  const at = (s: AppState, k: string, t: string) => billsFor(s, k, 125, t).map(b => b.amtGBP);
  const change = (s: AppState, amt: number, day: string) => repriceTicks(freeze(saveBill(s, uk('elec', amt, 5))), s.profile, day);
  let s = st({ ukItems: [uk('elec', 54, 5)] }, { startDate: '2026-10-03' });
  s = change(s, 37.34, '2026-12-23');
  assert.deepEqual(['2026-10', '2026-11', '2026-12', '2027-01'].map(k => at(s, k, '2026-12-23')[0]), [54, 54, 37.34, 37.34]);
  s = change(s, 61.5, '2027-02-10');   // the tariff goes up
  const all = ['2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'];
  assert.deepEqual(all.map(k => at(s, k, '2027-03-20')[0]), [54, 54, 37.34, 37.34, 61.5, 61.5]);
  s = change(change(s, 99, '2027-02-11'), 61.5, '2027-02-12');   // a typing mistake, put right
  assert.deepEqual(all.map(k => at(s, k, '2027-03-20')[0]), [54, 54, 37.34, 37.34, 61.5, 61.5]);
  assert.equal(change(s, 61.5, '2027-03-01').pay, s.pay, 'nothing changed, nothing written');
  // A bill marked unpaid stays unpaid; a yearly bill is only written into the months it is taken
  const u = st({ ukItems: [uk('elec', 54, 5)] }, { startDate: '2026-11-01', pay: { '2026-11': { 'uk:elec': { st: 'unpaid' } } } as unknown as AppState['pay'] });
  assert.equal(billsFor(change(u, 40, T), '2026-11', 125, T)[0].paid, false);
  const y = st({ ukItems: [{ id: 'tv', name: 'tv', amt: 170, day: 5, every: 12, from: '2026-10' }] }, { startDate: '2026-09-01' });
  assert.deepEqual(repriceTicks(saveBill(y, { ...y.profile!.ukItems![0], amt: 180 }), y.profile, T).pay, { '2026-10': { 'uk:tv': { st: 'paid', amt: 170 } } });
});

test('real salary: replaces the estimate, an early date starts the month, a far one is ignored, empty goes back', () => {
  const s = st({ payday: 25, salary: 40000 }, { months: { '2026-11': { salary: 1 } } });
  const a = saveMonth(s, '2026-12', { salary: '3100.50', carry: '-40', paidOn: '2026-12-18' });
  assert.equal(monthKey(a, T), '2026-12'); assert.equal(balance(a, '2026-12', 125, T, 2500).bank, 3060.5);
  assert.deepEqual(a.months!['2026-11'], { salary: 1 });
  assert.equal(saveMonth(s, '2026-12', { salary: 1, carry: 0, paidOn: '2026-11-25' }).months!['2026-12'].paidOn, undefined);
  assert.equal(balance(saveMonth(a, '2026-12', { salary: '', carry: '', paidOn: '2026-12-25' }), '2026-12', 125, T, 2500).estimated, true);
});

test('paid early: the balance after saving is the balance before plus the pay, whatever was entered, also when saved twice', () => {
  let seed = 7; const r = (n: number) => (seed = (seed * 16807) % 2147483647) % n, day = (n: number) => `2026-12-${String(n).padStart(2, '0')}`;
  for (let i = 0; i < 400; i++) {
    const t = 12 + r(13), today = day(t), paidOn = day(t - r(3));   // pay day 25: 12 to 24 December, entered up to two days later
    const s = st({ payday: 25, salary: 40000, rent: 900, rentDay: 1 + r(31), ukItems: [uk('a', 50 + r(90), 1 + r(31)), uk('b', 30, t)] }, {
      startDate: '2026-11-01', months: { '2026-11': { salary: r(2) ? 3000 : 0, carry: r(500) - 100 }, ...(r(3) ? {} : { '2026-12': { salary: 9, carry: 77, paidOn: '2026-12-28' } }) },
      items: Array.from({ length: 6 }, (_, k) => ({ id: 'i' + k, date: day(1 + r(t)), cat: r(4) ? 'groceries' : 'invest', amt: 1 + r(900) / 100 })),
      credits: [{ id: 'c', date: day(1 + r(t)), amt: r(80) }], bankAdj: { '2026-11': r(60) - 30 },
      pay: { '2026-11': { 'uk:a': { st: r(2) ? 'paid' : 'unpaid', amt: 44 } } } as unknown as AppState['pay'],
    });
    const { '2026-12': _, ...only } = s.months!, before = balance({ ...s, months: only }, '2026-11', 118.75, today, 2612.34).bank;
    const save = (x: AppState) => saveMonth(x, '2026-12', { salary: 3500, carry: earlyCarry(x, '2026-12', paidOn, 118.75, today, 2612.34), paidOn });
    const a = save(s), b = save(a);
    assert.equal(monthKey(a, today), '2026-12');
    assert.ok(Math.abs(balance(a, '2026-12', 118.75, today, 0).bank - before - 3500) < 0.011, `case ${i}`);
    assert.deepEqual(b.months, a.months);
    assert.deepEqual(a.months!['2026-11'], s.months!['2026-11']);
  }
});

test('around an early pay day a bill is listed once, and changing the pay date afterwards moves what was left', () => {
  const T = '2026-12-24', N = '2026-11', D = '2026-12', fx = 125, bank = (x: AppState) => balance(x, D, fx, T, 0).bank;
  const s = st({ payday: 25, ukItems: [uk('tv', 7.79, 23), uk('gas', 40, 1)] }, { startDate: '2026-10-25', months: { [N]: { salary: 4000, carry: 0 } }, items: [{ id: 'i', date: T, cat: 'groceries', amt: 40.74 }] });
  const early = saveMonth(s, D, { salary: 3000, carry: earlyCarry(s, D, '2026-12-23', fx, T, 0), paidOn: '2026-12-23' });
  const list = (x: AppState, k: string) => billsFor(x, k, fx, T).map(b => `${b.name} ${b.due} ${b.paid}`);
  assert.deepEqual(list(early, N), ['gas 2026-12-01 true']);
  assert.deepEqual(list(early, D), ['tv 2026-12-23 true', 'gas 2027-01-01 false', 'tv 2027-01-23 false']);
  assert.equal(bank(early).toFixed(2), '6911.47');
  const later = saveMonth(early, D, { salary: 3000, carry: movedCarry(early, D, T, fx, T), paidOn: T });
  assert.equal(later.months![D].carry, 3952.21);
  assert.equal(bank(later).toFixed(2), '6911.47');
  assert.deepEqual(list(later, N), ['gas 2026-12-01 true', 'tv 2026-12-23 true']);
  // the tick stays with the payment it was made on
  const un = togglePaid(early, billsFor(early, D, fx, T)[0]);
  assert.equal(bank(un).toFixed(2), '6919.26');
  const back = saveMonth(un, D, { salary: 3000, carry: movedCarry(un, D, T, fx, T), paidOn: T });
  assert.equal(bank(back).toFixed(2), '6919.26'); assert.deepEqual(list(back, D), ['gas 2027-01-01 false', 'tv 2027-01-23 false']);
});

test('late pay: bills due before it came still count in the new month', () => {
  const s = st({ payday: 1, rent: 1250, rentDay: 1, ukItems: [uk('tax', 142, 5)] }, { months: { '2026-12': { salary: 3900, paidOn: '2026-12-04' } } });
  const at = (k: string) => billsFor(s, k, 125, '2026-12-15').map(b => `${b.name} ${b.due}`);
  assert.deepEqual(at('2026-12'), ['Rent 2026-12-01', 'tax 2026-12-05']); assert.deepEqual(at('2026-11'), ['Rent 2026-11-01', 'tax 2026-11-05']);
  assert.equal(balance(s, '2026-12', 125, '2026-12-15', 0).bank, 2508);
});

test('every payment is listed exactly once, whatever day pay came on', () => {
  let seed = 11; const r = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
  for (let i = 0; i < 300; i++) {
    const payday = 1 + r(31), base = st({ payday, rent: 900, rentDay: 1 + r(31), ukItems: [uk('a', 5, 1 + r(31)), { ...uk('q', 9, 1 + r(31)), every: 3, from: '2026-08' }] });
    const months = Array.from({ length: 12 }, (_, k) => shiftKey('2026-06', k)), all = (x: AppState) => months.slice(1, -1).flatMap(k => billsFor(x, k, 125, '2027-12-31').map(b => b.key + ' ' + b.due)).sort();
    const paid: AppState = { ...base, months: Object.fromEntries(months.slice(3, -3).filter(() => r(2)).map(k => [k, { paidOn: new Date(Date.UTC(+k.slice(0, 4), +k.slice(5) - 1, Math.min(payday, 28) + r(21) - 10)).toISOString().slice(0, 10) }])) };
    assert.deepEqual(all(paid), all(base), `case ${i}`);
  }
});

test('other money in counts in its month, also on later days, and never lands in the future', () => {
  const a = saveCredit(st({}), { id: 'k', amt: 20.005, date: '2026-12-10', type: 'refund' }, T);
  assert.equal(balance(a, '2026-12', 125, T, 0).other, 20.01); assert.equal(balance(a, '2026-12', 125, '2026-12-31', 0).other, 20.01);
  assert.equal(saveCredit(a, { id: 'l', amt: 5, date: '2027-05-01' }, T).credits![1].date, T);
  const b = saveCredit(a, { ...a.credits![0], amt: 7 }, T); assert.equal(b.credits!.length, 1); assert.equal(creditsIn(b, '2026-12')[0].amt, 7);
});

test('budgets: categories add up to the total, and a new total keeps their shares', () => {
  const s = saveBudgets(st({ everyday: 600 }), [{ k: 'groceries', label: 'Groceries', budget: 300 }, { k: 'other', label: 'Other', budget: 100 }]);
  assert.equal(s.profile!.everyday, 400);
  const c = JSON.parse(JSON.stringify(s)) as AppState; scaleBudgets(c, 801);
  assert.deepEqual((c.cats as unknown as { budget: number }[]).map(x => x.budget), [601, 200]);
  const none = JSON.parse(JSON.stringify(st({}))) as AppState; scaleBudgets(none, 500); assert.equal(none.cats, null);
});

test('the spreadsheet has every entry once, quotes commas, and never starts a cell with a formula', () => {
  const s = st({}, { items: [{ id: '2', date: '2026-12-03', cat: 'invest', amt: 10, note: '=SUM(A1)' }, { id: '1', date: '2026-11-03', cat: 'other', amt: 2.5, note: 'Tea, "hot"' }] });
  assert.equal(spendingCsv(s, null, { other: 'Other' }, 100), 'Date,What,Category,Amount (GBP),Approx INR,Repeating\n2026-11-03,"Tea, ""hot""",Other,2.50,250,\n2026-12-03,\'=SUM(A1),invest,10.00,1000,');
  for (const [note, safe] of [['-2+3+cmd|x!A0', false], ['\r=1+1', false], [' @x', false], ['-5 off', false], ['-5.20', true], ['Tea', true]] as const)
    assert.equal(spendingCsv(st({}, { items: [{ id: '1', date: '2026-12-03', cat: 'other', amt: 1, note }] }), null, {}, 1).includes("'" + note), !safe, note);
  assert.equal(spendingCsv(s, '2026-12', {}, 100).split('\n').length, 2);
});

const fund = (o: Partial<Holding> = {}): Holding => ({ id: 'f', name: 'Fund', cty: 'in', type: 'mf', src: 'mf', code: '1', value: 0, paid: 0, hist: [], tx: [], ...o });
const nav = { meta: { scheme_name: 'Fund' }, data: [{ date: '18-12-2026', nav: '12' }, { date: '01-12-2026', nav: '10' }, { date: 'x', nav: '0' }, { date: '02-11-2026', nav: '8' }] };
test('funds: units come from the price on the day bought, and value from the latest price', () => {
  const s = addFundPrices(st({}), '1', nav, +new Date(T + 'T12:00')); assert.deepEqual(s.px!['mf:1'].pts.map(x => x[1]), [8, 10, 12]);
  const h = addPurchase(addPurchase(fund(), { mode: 'lump', amt: 1000, d: '2026-11-29' }, T, 'a'), { mode: 'lump', amt: 800, d: '2026-11-02' }, T, 'b');
  assert.deepEqual(h.tx!.map(t => t.id), ['b', 'a']);
  const L = valueLive(h, s.px, T); assert.equal(L.units, 200); assert.equal(L.holding.value, 2400); assert.equal(L.holding.paid, 1800);
  const own = valueLive(addPurchase(fund(), { mode: 'hold', amt: 1200, paid: 900, sip: 100, day: 5 }, T, 'c'), s.px, T).holding;
  assert.deepEqual([own.value, own.paid, own.tx!.length, own.sip!.start], [1200, 900, 0, '2026-12-20']);
  assert.equal(valueLive(addPurchase(fund(), { mode: 'lump', amt: 50, d: T }, T, 'd'), undefined, T).holding.value, 50, 'no price yet: what was paid');
  assert.equal(addFundPrices(s, '1', { status: 'error' }), s); assert.equal(addFundPrices(s, '1', null), s);
});
test('SIPs are added once a month, on the last day of short months', () => {
  assert.deepEqual(monthlyDates('2027-01-31', 31, '2027-04-01'), ['2027-01-31', '2027-02-28', '2027-03-31']);
  const h = fund({ sip: { amt: 100, day: 5, start: '2026-10-06' } }), a = refreshHoldings(st({}, { holdings: [h] }), T);
  assert.deepEqual(a.holdings![0].tx!.map(t => t.d), ['2026-11-05', '2026-12-05']); assert.equal(refreshHoldings(a, T), a, 'nothing new: same state');
});
test('shares: average price when bought, then the latest close', () => {
  const s = addStockPrices(st({}), 'TCS', { stocks: { dates: ['2026-12-11', '2026-12-18'], s: { TCS: { n: 'TCS Ltd.', c: [100, 110], l: 120, lt: '2026-12-18', d1: 1 } } } });
  assert.deepEqual(s.px!['stk:TCS'].pts, [['2026-12-11', 100], ['2026-12-18', 120]]);
  const h = addPurchase(addPurchase(fund({ src: 'stk', code: 'TCS' }), { mode: 'hold', amt: 1200, paid: 500, units: 10 }, T, 'a'), { mode: 'lump', amt: 220, units: 2, d: T }, T, 'b');
  const L = valueLive(h, s.px, T).holding; assert.deepEqual([L.value, L.paid], [1440, 720]);
});
test('EPF grows between updates; fixed values and imports do not; a new value restarts growth', () => {
  const epf = (o: Partial<Holding>): Holding => ({ id: 'e', name: 'EPF', cty: 'in', type: 'epf', value: 1000, paid: 900, hist: [['2025-12-19', 1000]], ...o });
  const v = (h: Holding) => refreshHoldings(st({}, { holdings: [h] }), T).holdings![0].value;
  assert.ok(Math.abs(v(epf({})) - 1082.5) < .1); assert.equal(v(epf({ rate: 0 })), 1000); assert.equal(v(epf({ type: 'nps' })), 1000);
  const e = editHolding(epf({}), { value: 2000 }, T); assert.equal(v(e), 2000); assert.equal(e.paid, 900);
  assert.deepEqual([addMoney(e, 50, T).value, addMoney(e, 50, T).paid, addMoney(e, 50, T).hist!.length], [2050, 950, 2]);
  assert.deepEqual(editHolding(epf({}), { name: 'New' }, T).hist, [['2025-12-19', 1000]], 'renaming is not a new value');
});
