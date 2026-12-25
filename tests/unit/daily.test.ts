import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, balance, billsFor, commitments, dueIn, isoDay, matchBank, monthKey, needsMonth, periodRange, todayStats, togglePaid } from '../../src/lib/daily.ts';
import { billReminders, buildIcs } from '../../src/lib/reminders.ts';
import type { AppState, Profile } from '../../src/lib/types.ts';
import { freeze } from './helpers/fixtures.ts';

const T = '2026-12-19';
const st = (profile: Profile | null, o: Partial<AppState> = {}): AppState => freeze({ v: 1, profile, checks: {}, items: [], cats: null, ...o });
const uk = (id: string, amt: number, day: number, every: 1 | 3 | 6 | 12 = 1, from = '') => ({ id, name: id, amt, day, every, from });
const spend = (date: string, amt: number, cat = 'other') => ({ id: date + amt + cat, date, amt, cat });

test('months follow pay day, across summer time, short months and an early salary', () => {
  const s = st({ payday: 25 });
  assert.equal(monthKey(s, '2026-07-10'), '2026-06');       // Spending used to file this under May
  assert.equal(monthKey(s, '2026-07-25'), '2026-07');
  assert.equal(monthKey(s, '2026-01-03'), '2025-12');
  assert.deepEqual(periodRange(s, '2026-12'), { start: '2026-12-25', end: '2027-01-24', days: 31 });
  assert.equal(monthKey(st({ payday: 31 }), '2026-02-28'), '2026-02');
  assert.deepEqual(periodRange(st({}), '2026-02'), { start: '2026-02-01', end: '2026-02-28', days: 28 });
  const early = st({ payday: 25 }, { months: { '2026-12': { paidOn: '2026-12-18' } } });
  assert.equal(monthKey(early, T), '2026-12');
  assert.equal(periodRange(early, '2026-11').end, '2026-12-17');
  assert.equal(dueIn(s, '2026-12', 10), '2027-01-10');
  assert.equal(isoDay(new Date(2026, 6, 1, 0, 30)), '2026-07-01');
});

test('the balance counts only bills that are paid; the rest are still to pay', () => {
  const s = st({ rent: 1000, rentDay: 1, ukItems: [uk('council', 150, 22), uk('phone', 20, 5)] }, { items: [spend('2026-12-03', 60), spend('2026-12-04', 100, 'invest'), spend('2026-11-30', 999)] });
  const b = balance(s, '2026-12', 125, T, 3000);
  assert.deepEqual([b.paid, b.toPay, b.spent, b.inv, b.bank], [1020, 150, 60, 100, 1820]);
  assert.deepEqual(b.bills.map(x => x.key), ['rent', 'uk:phone']);
  const un = balance(togglePaid(s, b.bills[0]), '2026-12', 125, T, 3000);
  assert.deepEqual([un.bank, un.toPay], [2820, 1150]);      // unticking rent puts it back in the bank
});

test('quarterly and yearly bills count only when taken; with no month known they count every month, as in the old app, and are flagged', () => {
  const s = st({ ukItems: [uk('car', 600, 10, 12, '2026-03'), uk('water', 90, 10, 3, '2026-09'), uk('tv', 170, 10, 12)] });
  assert.deepEqual(billsFor(s, '2026-12', 125, T).map(b => b.name), ['tv', 'water']);
  assert.deepEqual(billsFor(s, '2027-03', 125, T).map(b => b.name), ['car', 'tv', 'water']);
  assert.deepEqual(billsFor(s, '2026-02', 125, T).map(b => b.name), ['tv']);
  assert.deepEqual(commitments(s.profile!).filter(needsMonth).map(c => c.name), ['tv']);
});

test('India: loans and items convert at the rate; the Indian account never touches the UK balance; skips and old ticks hold', () => {
  const s = st({ debts: { car: { emi: 12500 } }, indiaItems: [
    { id: 'a', name: 'Family', amt: 25000, kind: 'cost', src: 'uk' }, { id: 'b', name: 'LIC', amt: 5000, kind: 'cost', src: 'in' },
    { id: 'c', name: 'SIP', amt: 6250, kind: 'invest', src: 'uk' }] },
    { skip: { '2026-12': { 'debt:car': 1 } }, pay: { '2026-12': { 'inv:c': { st: 'unpaid' } } } as unknown as AppState['pay'] });
  const b = balance(s, '2026-12', 125, T, 1000);
  assert.deepEqual([b.paid, b.toPay, b.bank], [200, 50, 800]);
  assert.equal(billsFor(s, '2026-12', 125, T).length, 3);
  assert.deepEqual(commitments({ indiaOther: 9000 }).map(c => [c.key, c.amt]), [['item:family', 9000]]);
});

test('real salary, carry-over and other money in; a paid amount that differed; auto-paid off', () => {
  const s = st({ autoPaid: false, rent: 1000 }, { startDate: '2026-12-01', months: { '2026-12': { salary: 3100, carry: 200 } },
    credits: [{ id: '1', date: '2026-12-02', amt: 50 }, { id: '2', date: '2026-11-02', amt: 70 }], pay: { '2026-12': { rent: { st: 'paid', amt: 950 } } } as unknown as AppState['pay'] });
  const b = balance(s, '2026-12', 125, T, 1);
  assert.deepEqual([b.estimated, b.moneyIn, b.paid, b.bank], [false, 3350, 950, 2400]);
});

test('matching the bank lands exactly on the typed figure, repeats safely and clears', () => {
  let s = st({ rent: 1000 });
  const bank = () => balance(s, '2026-12', 125, T, 3000).bank;
  for (const want of [1934.56, -20, 0]) { s = matchBank(s, '2026-12', bank(), want); assert.equal(bank(), want); }
  s = matchBank(s, '2026-12', 0, null);
  assert.equal(bank(), 2000);
  assert.deepEqual(s.bankAdj, {});
});

test('today: the rest of the budget is shared over the days left', () => {
  // 13 days left including the 19th; £130 remained this morning
  const s = st({}, { items: [spend('2026-12-02', 470), spend(T, 4), spend(T, 500, 'invest'), spend('2026-11-28', 80)] });
  const t = todayStats(s, T, 600);
  assert.deepEqual([t.daysLeft, t.allow, t.spent, t.left, t.monthLeft], [13, 10, 4, 6, 126]);
  assert.equal(t.week.length, 7); assert.deepEqual(t.week[6], { day: T, spent: 4 });
  assert.ok(Math.abs(t.toCome - (474 / 19) * 12) < 1e-9);
  const over = todayStats(st({}, { items: [spend('2026-12-02', 700)] }), T, 600);
  assert.deepEqual([over.allow, over.monthLeft], [0, -100]);
  const first = todayStats(st({}), '2026-12-01', 600);
  assert.deepEqual([first.paced, first.toCome], [false, 600]);
  assert.equal(todayStats(st({}), '2026-12-31', 600).daysLeft, 1);
});

test('the 7-day chart marks days that belong to last month', () => {
  const s = st({ payday: 25 }, { items: [spend('2026-12-24', 30), spend('2026-12-25', 5)] });
  // The count must agree with the month each day is filed under, on every day of the changeover
  const early = st({ payday: 25 }, { months: { '2026-12': { paidOn: '2026-12-18' } } }), late = st({ payday: 25 }, { months: { '2026-12': { paidOn: '2026-12-28' } } });
  for (const x of [s, early, late, st({ payday: 31 }), st({})]) for (let d = '2026-12-01'; d < '2027-04-05'; d = addDays(d, 1)) {
    const t = todayStats(x, d, 600);
    assert.equal(t.old, t.week.filter(w => monthKey(x, w.day) !== monthKey(x, d)).length, d);
  }
  assert.deepEqual(['2026-12-24', '2026-12-25', '2026-12-27', '2026-12-31'].map(d => todayStats(s, d, 600).old), [0, 6, 4, 0]);
  assert.equal(todayStats(early, '2026-12-19', 600).old, 5);
});

test('reminders: next unpaid date, repeat interval, month-end days, alert time, no amounts, safe text', () => {
  const s = st({ payday: 25, rent: 1234, rentDay: 1, ukItems: [uk('Tax; a,b\nBEGIN:VEVENT', 150, 22), uk('car', 600, 10, 12, '2027-02'), uk('gym', 30, 31), uk('tv', 170, 5, 12)] });
  assert.deepEqual(billReminders(s, T).map(r => [r.id, r.start, r.every]),
    [['rent', '2027-01-01', 1], ['uk:Tax; a,b\nBEGIN:VEVENT', '2026-12-22', 1], ['uk:car', '2027-03-10', 12], ['uk:gym', '2026-12-28', 1]]);
  const ics = buildIcs(s, { bills: true, payday: true, daily: '20:30', lead: 1 }, new Date(2026, 11, 19, 10));
  assert.ok(!/1234|600|£/.test(ics));
  assert.equal(ics.match(/^BEGIN:VEVENT/gm)?.length, 6);
  assert.equal(ics.match(/^TRIGGER:-PT15H/gm)?.length, 4);
  assert.match(ics, /DTSTART;VALUE=DATE:20270310\r\nRRULE:FREQ=MONTHLY;INTERVAL=12;BYMONTHDAY=10\r\n/);
  assert.match(ics, /DTSTART:20261219T203000\r\nDURATION:PT5M\r\nRRULE:FREQ=DAILY/);
  assert.match(ics, /UID:payday@setu\r\n[^]*?DTSTART;VALUE=DATE:20261225/);
  assert.ok(ics.split('\r\n').every(l => Buffer.byteLength(l) <= 75) && !/[^\r]\n/.test(ics));
  const gym31 = billReminders(st({ ukItems: [uk('gym', 30, 31)] }), '2026-12-30');
  assert.equal(gym31[0].start, '2027-01-28');
});
