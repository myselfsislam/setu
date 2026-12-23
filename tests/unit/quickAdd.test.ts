import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alreadyThere, categoryOf, joinHeard, parseBill, parseSpeech } from '../../src/lib/quickAdd.ts';

const T = '2026-12-19';   // a Saturday
const C = [['groceries', 'Groceries'], ['transport', 'Transport'], ['eating', 'Eating out'], ['shopping', 'Shopping'], ['other', 'Other']].map(([k, label]) => ({ k, label }));
const say = (s: string) => parseSpeech(s, T, C).map(d => [d.amt, d.note, d.cat, d.date.slice(5), ...(d.cur === 'gbp' ? [] : [d.cur])]);
const is = (s: string, ...want: unknown[][]) => assert.deepEqual(say(s), want, s);

test('one thing, however the amount is said', () => {
  is('£12.50 at Tesco', [12.5, 'Tesco', 'groceries', '12-19']);
  is('I spent 12 pounds 50 at Tesco', [12.5, 'Tesco', 'groceries', '12-19']);
  is('twelve pounds fifty at Tesco', [12.5, 'Tesco', 'groceries', '12-19']);
  is('12 pounds and 50 pence at Tesco', [12.5, 'Tesco', 'groceries', '12-19']);
  is('twelve fifty on lunch', [12.5, 'Lunch', 'eating', '12-19']);
  is('12:50 for lunch', [12.5, 'Lunch', 'eating', '12-19']);
  is('lunch 8.40', [8.4, 'Lunch', 'eating', '12-19']);
  is('Coffee for a fiver', [5, 'Coffee', 'eating', '12-19']);
  is('80p on a banana', [0.8, 'Banana', 'groceries', '12-19']);
  is('a hundred and twenty pounds on shoes', [120, 'Shoes', 'shopping', '12-19']);
  is('£1,234.56 for a laptop', [1234.56, 'Laptop', 'other', '12-19']);
  is('two hundred and five pounds for the dentist', [205, 'Dentist', 'other', '12-19']);
  is('four ninety nine at Boots', [4.99, 'Boots', 'shopping', '12-19']);
  is('twenty five quid on petrol', [25, 'Petrol', 'transport', '12-19']);
  is('2 coffees for £6.40', [6.4, '2 coffees', 'eating', '12-19']);
  is('I paid 15 pounds for 2 pizzas', [15, '2 pizzas', 'eating', '12-19']);
  is('taxi was 14 pounds', [14, 'Taxi', 'transport', '12-19']);
  is('500 rupees for lunch', [500, 'Lunch', 'eating', '12-19', 'inr']);
  is('a pound fifty on sweets', [1.5, 'Sweets', 'other', '12-19']);
  is('H and M 40 pounds', [40, 'H&M', 'shopping', '12-19']);
  is('$20 at the airport', [20, 'Airport', 'other', '12-19', 'other']);
});
test('pounds that the browser writes as a weight, as Chrome really does', () => {
  is('12.5 lb in Tesco', [12.5, 'Tesco', 'groceries', '12-19']);
  is('I spent 12.5 lb at Tesco and 3 lbs on the bus yesterday', [12.5, 'Tesco', 'groceries', '12-18'], [3, 'Bus', 'transport', '12-18']);
  is('3 lb 50 on coffee', [3.5, 'Coffee', 'eating', '12-19']);
  is('12 lb at Tesco and £3 on the bus', [12, 'Tesco', 'groceries', '12-19'], [3, 'Bus', 'transport', '12-19']);
  is('£4 for 2 lb of apples', [4, '2 lb of apples', 'other', '12-19']);
  is('2 lb of apples for 4 pounds', [4, '2 lb of apples', 'other', '12-19']);
  is('£12 at Tesco and 2 lb potatoes', [12, 'Tesco and 2 lb potatoes', 'groceries', '12-19']);
  is('£12 at Tesco and lunch 8 lb yesterday', [12, 'Tesco', 'groceries', '12-18'], [8, 'Lunch', 'eating', '12-18']);
  is('12.5 in Tesco', [12.5, 'Tesco', 'groceries', '12-19']);
  is('lunch 8.5', [8.5, 'Lunch', 'eating', '12-19']);
});
test('pieces of speech: repeats replace, new words add', () => {
  assert.equal(joinHeard(['12', '12 pounds', '12 pounds at Tesco']), '12 pounds at Tesco');
  assert.equal(joinHeard(['£12 at Tesco', ' and £3 on the bus', '']), '£12 at Tesco and £3 on the bus');
  assert.equal(joinHeard(['1', '12 pounds']), '1 12 pounds');
  assert.equal(joinHeard([]), '');
});
test('several things in one go', () => {
  is('12 pounds at Tesco and 3 pounds 50 on coffee', [12, 'Tesco', 'groceries', '12-19'], [3.5, 'Coffee', 'eating', '12-19']);
  is('£12 at Tesco and 5 on the bus', [12, 'Tesco', 'groceries', '12-19'], [5, 'Bus', 'transport', '12-19']);
  is('Tesco £12, fish and chips £9', [12, 'Tesco', 'groceries', '12-19'], [9, 'Fish and chips', 'other', '12-19']);
  is('£30 at Marks and Spencer, bus £3', [30, 'Marks and Spencer', 'shopping', '12-19'], [3, 'Bus', 'transport', '12-19']);
  is('£4 on milk and bread and £2 for the bus', [4, 'Milk and bread', 'groceries', '12-19'], [2, 'Bus', 'transport', '12-19']);
  is('£9 for 2 pizzas and 3 cokes', [9, '2 pizzas and 3 cokes', 'eating', '12-19']);
  is('lunch £8 coffee £3', [8, 'Lunch', 'eating', '12-19'], [3, 'Coffee', 'eating', '12-19']);
  is('yesterday I spent £12 at Tesco and £5 on a taxi', [12, 'Tesco', 'groceries', '12-18'], [5, 'Taxi', 'transport', '12-18']);
  is('£12 at Tesco today and £5 on the bus yesterday', [12, 'Tesco', 'groceries', '12-19'], [5, 'Bus', 'transport', '12-18']);
});
test('run together, as speech often is', () => {
  is('spent 20 on petrol 5 on parking', [20, 'Petrol', 'transport', '12-19'], [5, 'Parking', 'transport', '12-19']);
  is('I bought milk for two pounds bread for one pound fifty and eggs for three pounds', [2, 'Milk', 'groceries', '12-19'], [1.5, 'Bread', 'groceries', '12-19'], [3, 'Eggs', 'groceries', '12-19']);
  is('I got groceries for thirty two pounds and then took an Uber for eight fifty', [32, 'Groceries', 'groceries', '12-19'], [8.5, 'Took an Uber', 'transport', '12-19']);
});
test('days, and their numbers never become money', () => {
  is('£5 lunch on Monday', [5, 'Lunch', 'eating', '12-14']);
  is('£5 lunch last Saturday', [5, 'Lunch', 'eating', '12-12']);
  is('£5 lunch the day before yesterday', [5, 'Lunch', 'eating', '12-17']);
  is('£5 lunch two days ago', [5, 'Lunch', 'eating', '12-17']);
  is('lunch 5 pounds on the 5th of December', [5, 'Lunch', 'eating', '12-05']);
  is('Spent £15.99 on 12/12 at Argos', [15.99, 'Argos', 'shopping', '12-12']);
  is('lunch 5 pounds on december 3rd', [5, 'Lunch', 'eating', '12-03']);
  assert.equal(parseSpeech('£5 lunch on 30 December', T, C)[0].date, '2025-12-30');   // not the future
  assert.equal(parseSpeech('£5 on the 31st', T, C)[0].date, T);                        // no such day in November
  assert.equal(parseSpeech('£5 on the 25th', '2026-01-10', C)[0].date, '2025-12-25');
});
test('nothing is made up', () => {
  is('lunch at Pret', [null, 'Lunch at Pret', 'eating', '12-19']);
  is('', ...[]); is('   ', ...[]);
  is('£0 lunch', [null, 'Lunch', 'eating', '12-19']);
  for (const s of ['and', ',', '£', '. . .', 'and and and', '£ £ £', '12', 'yesterday', '1 2 3 4 5', '£5 £5 £5', 'and £5', '\u0001\ue000\u0002']) for (const d of parseSpeech(s, T, C)) {
    assert.ok(d.amt === null || d.amt > 0, s); assert.match(d.date, /^\d{4}-\d\d-\d\d$/); assert.doesNotMatch(d.note, /[\u0001\u0002\ue000-\uefff£]/);
  }
});
test('random sentences give back exactly what was said', () => {
  const things = ['Tesco', 'the bus', 'lunch', 'shoes', 'milk and bread', 'Marks and Spencer'], R = (n: number) => Math.floor(Math.random() * n);
  for (let i = 0; i < 3000; i++) {
    const L = Array.from({ length: 1 + R(3) }, () => ({ a: (1 + R(20000)) / 100, t: things[R(things.length)] }));
    const s = L.map(x => `£${x.a.toFixed(2)} on ${x.t}`).join([' and ', ', ', ' then ', ', and '][R(4)]);
    assert.deepEqual(parseSpeech(s, T, C).map(d => d.amt), L.map(x => x.a), s);
  }
});
test('category: what you named, then what you chose before, then common words', () => {
  assert.equal(categoryOf('Tesco', C, [{ id: 'a', date: T, cat: 'eating', amt: 1, note: 'tesco', created: 1 }]), 'eating');
  assert.equal(categoryOf('Tesco', C, [{ id: 'a', date: T, cat: 'gone', amt: 1, note: 'tesco' }]), 'groceries');
  assert.equal(categoryOf('Tesco on pets', [...C, { k: 'p', label: 'Pets' }]), 'p');
  assert.equal(categoryOf('Uber Eats', C), 'eating');
  assert.equal(categoryOf('Tesco', [{ k: 'x', label: 'Mine (all)' }]), 'x');
});

const bill = (t: string) => { const d = parseBill(t, T, C); return [d.amt, d.note, d.cat, d.date, d.cur, d.sure]; };
test('receipts: the total, not the subtotal, cash, change or card number', () => {
  assert.deepEqual(bill(`TESCO
Express
Milk 2L 1.65
Bread 1.20
SUBTOTAL 9.35
Clubcard savings -1.00
TOTAL £8.35
CASH £10.00
CHANGE £1.65
18/12/2026 14:32`), [8.35, 'Tesco', 'groceries', '2026-12-18', 'gbp', true]);
  assert.deepEqual(bill(`THE CURRY HOUSE
12 High Street
Table 4
Lamb Rogan Josh 12.95
Total 38.40
Service charge 12.5% 4.80
Total to pay 43.20
VAT @20% 7.20
Visa **** 1234
5 Dec 2026`), [43.2, 'The Curry House', 'eating', '2026-12-05', 'gbp', true]);
  assert.deepEqual(bill('Total 12.00\nSub total 10.00\nTotal VAT 2.00\nTotal items 3.00'), [12, '', 'other', T, 'gbp', true]);
  assert.deepEqual(bill('Total\n£1,245.00\nItems 3'), [1245, '', 'other', T, 'gbp', true]);
  assert.deepEqual(bill('10:41\nPayment successful\nYou paid Sharma Stores\n₹ 1,250\nUPI ref 123456789012'), [1250, 'Sharma Stores', 'other', T, 'inr', false]);
  // as the reader really returns it: no ₹, or another character in its place
  for (const a of ['%1,250', '1,250', '= 1250']) assert.deepEqual(bill(`9:41\nPayment Successful\nPaid to\nSharma General Store\n${a}\n19 Dec 2026, 10:22 AM\nUPI transaction ID 634512349876`), [1250, 'Sharma General Store', 'other', T, 'inr', false]);
  assert.deepEqual(bill('Amazon.co.uk\nOrder Total: £31.97\nArriving Monday 21 December'), [31.97, 'Amazon', 'shopping', T, 'gbp', true]);
  assert.deepEqual(bill('9:41\nUber\n£14.32\nAvailable balance £2,310.55'), [14.32, 'Uber', 'transport', T, 'gbp', false]);
  assert.deepEqual(bill('Amazon.com\nOrder total: $20.00'), [20, 'Amazon', 'shopping', T, 'other', true]);
});
test('a picture with no bill in it gives nothing to save', () => {
  for (const t of ['', '\n\n', 'hello world', 'Tel 020 7946 0018', '18/12/2026 14:32', '50% off']) assert.equal(parseBill(t, T, C).amt, null, t);
  assert.equal(parseBill('Total 5.00\n25/12/2026', T, C).date, T);      // never in the future
  assert.equal(parseBill('Total 5.00\n12/18/2026', T, C).date, '2026-12-18');
});
test('repeats are spotted', () => {
  const items = [{ id: 'a', date: T, cat: 'other', amt: 12.5 }];
  assert.equal(alreadyThere(items, 12.5, T)?.id, 'a'); assert.equal(alreadyThere(items, 12.5, '2026-12-18'), undefined); assert.equal(alreadyThere(items, 12.51, T), undefined);
});
