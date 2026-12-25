// Day-to-day money maths: pay-period months, bills, the bank balance and today's allowance.
// Ports the rules of the old app, removed 2026-12-20 (mKey, periodRange, commitments, billsFor, bankParts, dayAllow) so both
// apps show the same figures for the same setu-v1 data. Every screen reads months, bills and the balance
// from here. Pure: `today` (local YYYY-MM-DD), the FX rate and the pay estimate are passed in.
import type { AppState, Commitment, Credit, MonthData, Profile } from './types.ts';

// ── Dates (local time; toISOString() would shift a day, or a month, during British Summer Time) ──
const p2 = (n: number) => String(n).padStart(2, '0');
export const isoDay = (d: Date): string => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const noon = (s: string) => new Date(s + 'T12:00');
export const addDays = (s: string, n: number): string => { const d = noon(s); d.setDate(d.getDate() + n); return isoDay(d); };
export const daysBetween = (a: string, b: string): number => Math.round((+noon(b) - +noon(a)) / 864e5);
const num = (v: unknown) => Number(v) || 0;

export function shiftKey(key: string, n: number): string {
  const d = new Date(+key.slice(0, 4), +key.slice(5, 7) - 1 + n, 1);
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}`;
}
const mDiff = (a: string, b: string) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7));

// ── Pay-period months. A key is the calendar month the period STARTS in: pay day 25 makes 25 Sep–24 Oct "2026-09". ──
export const payDay = (s: AppState): number => Math.min(31, Math.max(1, parseInt(String(s.profile?.payday), 10) || 1));

/** `day` in a calendar month, or the last day of a shorter one. */
const dayIn = (key: string, day: number) => `${key}-${p2(Math.min(day, new Date(+key.slice(0, 4), +key.slice(5, 7), 0).getDate()))}`;
const normStart = (s: AppState, key: string) => dayIn(key, payDay(s));
/** The day salary really arrived (entered in the legacy app), if within 15 days of the usual pay day. Counted in
 *  hours, not whole days, because the legacy app does: 15 days across the October clock change is just outside. */
function paidOn(s: AppState, key: string): string | null {
  const po = (s.months?.[key] as MonthData | undefined)?.paidOn;
  return po && /^\d{4}-\d{2}-\d{2}$/.test(po) && Math.abs(+noon(po) - +noon(normStart(s, key))) <= 15 * 864e5 ? po : null;
}
export function monthKey(s: AppState, day: string): string {
  let key = day.slice(0, 7);
  if (day < normStart(s, key)) key = shiftKey(key, -1);
  const next = paidOn(s, shiftKey(key, 1));
  if (next && next <= day) return shiftKey(key, 1);
  const cur = paidOn(s, key);
  return cur && cur > day ? shiftKey(key, -1) : key;
}
export function periodRange(s: AppState, key: string): { start: string; end: string; days: number } {
  const start = paidOn(s, key) ?? normStart(s, key), nk = shiftKey(key, 1);
  const end = addDays(paidOn(s, nk) ?? normStart(s, nk), -1);
  return { start, end, days: daysBetween(start, end) + 1 };
}
/** The date a bill taken on `day` falls on in the month, going by the usual pay day: an early or late one doesn't move bills. */
export function dueIn(s: AppState, key: string, day: number): string {
  const { start, end } = periodRange({ ...s, months: {} }, key);
  return [key, shiftKey(key, 1)].map(k => dayIn(k, day)).find(d => d >= start && d <= end) ?? start;
}

// ── Bills ──
const DEBT_NAMES: Record<string, string> = { card: 'Credit card', personal: 'Personal loan', car: 'Car loan', home: 'Home loan', unsecured: 'Unsecured loan' };

/** Every regular payment, before asking whether it falls in a given month. Keys match the legacy app's. */
export function commitments(p: Profile): Commitment[] {
  const out: Commitment[] = [];
  const old = p as Profile & { bills?: number; plBal?: number };
  const add = (key: string, name: string, amt: unknown, o: Partial<Commitment>) => {
    if (num(amt) > 0) out.push({ key, name: String(name ?? ''), amt: num(amt), cur: 'gbp', day: 1, every: 1, from: '', grp: 'uk', src: 'uk', ...o });
  };
  add('rent', 'Rent', p.rent, { day: num(p.rentDay) || 1, from: p.rentFrom || '' });
  for (const x of Array.isArray(p.ukItems) ? p.ukItems : [{ id: 'bills', name: 'Bills', amt: num(old.bills), every: 1, day: 1, from: '' }]) {
    if (x?.id) add('uk:' + x.id, x.name, x.amt, { day: num(x.day) || 1, from: x.from || '', every: [3, 6, 12].includes(+x.every) ? +x.every : 1 });
  }
  for (const x of p.ukDebts ?? []) if (x) add('ukd:' + x.id, x.name || 'UK debt', x.pay, { day: num(x.day) || 1 });

  const india = (x: { id?: string; src?: string; day?: number; from?: string }): Partial<Commitment> =>
    ({ cur: 'inr', grp: 'in', src: x.src === 'in' ? 'in' : 'uk', day: num(x.day) || 5, from: x.from || '' });
  if (p.debts) for (const [k, d] of Object.entries(p.debts)) { if (d) add('debt:' + k, d.name?.trim() || DEBT_NAMES[k] || k, d.emi, india(d)); }
  else add(num(old.plBal) ? 'debt:personal' : 'debt:car', 'Loan EMI', p.emi, india({}));
  const items = Array.isArray(p.indiaItems) ? p.indiaItems
    : [{ id: 'family', name: 'Family & insurance', amt: num(p.indiaOther ?? p.india) }, { id: 'sip', name: 'SIPs', amt: num(p.sip) }];
  for (const x of items) if (x?.id) add('item:' + x.id, x.name, x.amt, india(x));
  return out;
}

/** A quarterly or yearly bill is only charged in some months, so it needs to know which. */
export const needsMonth = (c: Commitment): boolean => c.every > 1 && !c.from;

/** With no month known it counts every month, as in the legacy app, and Bills asks for the month. */
const falls = (c: Commitment, key: string) => (!c.from || key >= c.from) && mDiff(c.from || key, key) % c.every === 0;
const applies = (s: AppState, c: Commitment, key: string) => falls(c, key) && !s.skip?.[key]?.[c.key];
/** Bills the user chose not to count this month, so they can be counted again. */
export const skippedFor = (s: AppState, key: string): Commitment[] =>
  s.profile ? commitments(s.profile).filter(c => falls(c, key) && !!s.skip?.[key]?.[c.key]) : [];

/** `month`: the month it belongs to, and where its tick is kept. Differs from the month it's listed in only around an early pay day. */
export interface Bill extends Commitment { month: string; due: string; paid: boolean; amtGBP: number }
type PayMap = Record<string, Record<string, { st: string; amt?: number }>>;

/** Bills charged in the month, in the order they leave. A bill counts as paid from its due date unless ticked otherwise.
 *  Due dates come from the usual pay day. When the next pay came early, bills due from that day on are listed in the next month instead.
 *  When it came late, bills stay in their own month, also those due before the pay came. */
export function billsFor(s: AppState, key: string, fx: number, today: string): Bill[] {
  if (!s.profile) return [];
  const r = periodRange(s, key), auto = s.profile.autoPaid !== false, all = commitments(s.profile);
  return [shiftKey(key, -1), key].flatMap(month => all.filter(c => applies(s, c, month)).map(c => {
    const ticks = (s.pay as unknown as PayMap | undefined)?.[month] ?? {};
    // Earlier versions of this app saved India ticks under in:/inv: instead of the legacy item: key.
    const id = c.key.replace(/^item:/, ''), o = ticks[c.key] ?? (c.grp === 'in' ? ticks['in:' + id] ?? ticks['inv:' + id] : undefined);
    const due = dueIn(s, month, c.day), paid = o ? o.st === 'paid' : auto && due <= today;
    const amt = o?.st === 'paid' && o.amt != null ? num(o.amt) : c.amt;
    return { ...c, month, due, paid, amt, amtGBP: c.cur === 'inr' ? amt / fx : amt };
  })).filter(b => (b.month < key ? b.due >= r.start : b.due <= r.end)).sort((a, b) => a.due.localeCompare(b.due) || a.name.localeCompare(b.name));
}

export function togglePaid(s: AppState, b: Bill): AppState {
  const pay = (s.pay ?? {}) as unknown as PayMap;
  const next = { ...pay, [b.month]: { ...pay[b.month], [b.key]: b.paid ? { st: 'unpaid' } : { st: 'paid', amt: b.amt } } };
  return { ...s, pay: next as unknown as AppState['pay'] };
}

/** After an edit: a new amount counts from this month on. Paid bills of earlier months keep the amount they had, which is
 *  written down for those that were never ticked by hand. `old`: the profile before the edit. */
export function repriceTicks(s: AppState, old: Profile | null | undefined, today: string): AppState {
  if (!s.profile || !old) return s;
  const was = new Map(commitments(old).map(c => [c.key, c.amt])), now = monthKey(s, today);
  const next = new Map(commitments(s.profile).filter(c => was.get(c.key) !== c.amt).map(c => [c.key, c.amt]));
  if (!next.size) return s;
  const pay = { ...s.pay } as unknown as PayMap;
  const put = (k: string, key: string, amt: number) => { pay[k] = { ...pay[k], [key]: { st: 'paid', amt } }; };
  for (let k = monthKey(s, s.items.reduce((d, x) => (x.date < d ? x.date : d), s.startDate || today)); k < now; k = shiftKey(k, 1))
    for (const b of billsFor({ ...s, profile: old }, k, 1, today)) if (b.paid && next.has(b.key)) put(b.month, b.key, b.amt);
  for (const k in pay) if (k >= now) for (const [key, amt] of next) if (pay[k]?.[key]?.st === 'paid') put(k, key, amt);
  return { ...s, pay: pay as unknown as AppState['pay'] };
}

// ── The balance ──
export interface Balance {
  salary: number; estimated: boolean; carry: number; other: number; moneyIn: number;
  bills: Bill[]; toPayList: Bill[]; paid: number; toPay: number; spent: number; inv: number; adj: number; bank: number;
}
const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((t, x) => t + f(x), 0);
const isInvest = (x: { cat?: string }) => x.cat === 'invest';

/** estPay: monthly take-home to use until the month's real salary is entered. */
export function balance(s: AppState, key: string, fx: number, today: string, estPay: number): Balance {
  const m = s.months?.[key], salary = num(m?.salary) || estPay, carry = num(m?.carry);
  const began = s.items.reduce((d, x) => (x.date < d ? x.date : d), s.startDate || today); // legacy startDay()
  const other = sum((s.credits ?? []).filter((c): c is Credit => !!c && c.date >= began && monthKey(s, c.date) === key), c => num(c.amt));
  const items = s.items.filter(x => monthKey(s, x.date) === key);
  const spent = sum(items.filter(x => !isInvest(x)), x => num(x.amt)), inv = sum(items.filter(isInvest), x => num(x.amt));
  // Payments made from the Indian account never touch the UK balance.
  const uk = billsFor(s, key, fx, today).filter(b => b.src !== 'in');
  const bills = uk.filter(b => b.paid), toPayList = uk.filter(b => !b.paid);
  const paid = sum(bills, b => b.amtGBP), toPay = sum(toPayList, b => b.amtGBP), adj = num(s.bankAdj?.[key]);
  const moneyIn = salary + carry + other;
  return { salary, estimated: !num(m?.salary), carry, other, moneyIn, bills, toPayList, paid, toPay, spent, inv, adj, bank: moneyIn - paid - spent - inv + adj };
}

/** Store the gap between Setu and the real bank balance. null clears the month's adjustment. */
export function matchBank(s: AppState, key: string, shown: number, actual: number | null): AppState {
  const adj = { ...s.bankAdj };
  if (actual === null) delete adj[key];
  else adj[key] = Math.round((num(adj[key]) + actual - shown) * 100) / 100;
  return { ...s, bankAdj: adj };
}

// ── Today ──
/** old: how many of the 7 days in `week` belong to last month, so are not part of this budget. */
export interface Today {
  spent: number; allow: number; left: number; daysLeft: number; monthLeft: number;
  week: { day: string; spent: number }[]; old: number; perDay: number; toCome: number; paced: boolean;
}
/** What is left of the budget, shared equally over today and the days still to come. */
export function todayStats(s: AppState, today: string, budget: number): Today {
  const key = monthKey(s, today), r = periodRange(s, key), items = s.items.filter(x => !isInvest(x));
  const on = (d: string) => sum(items.filter(x => x.date === d), x => num(x.amt));
  const spent = on(today), total = sum(items.filter(x => monthKey(s, x.date) === key), x => num(x.amt));
  const daysLeft = daysBetween(today, r.end) + 1, allow = Math.max(0, (budget - total + spent) / daysLeft);
  // Spending still to come: at the current pace from day 3, and before that whatever is left of the budget.
  const day = daysBetween(r.start, today) + 1, paced = day >= 3 && total > 0;
  const toCome = paced ? (total / day) * (r.days - day) : Math.max(0, budget - total);
  return {
    spent, allow, left: allow - spent, daysLeft, monthLeft: budget - total, perDay: budget / r.days, toCome, paced, old: Math.max(0, 7 - day),
    week: [-6, -5, -4, -3, -2, -1, 0].map(n => addDays(today, n)).map(day => ({ day, spent: on(day) })),
  };
}
