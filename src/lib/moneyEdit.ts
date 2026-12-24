// LAZY (MoneySheet only). Edits to everyday money. Each takes the latest saved state and returns a new one.
// Field names and side effects match the old app's forms, because both apps use the same data.
import { addDays, balance, monthKey, periodRange, shiftKey } from './daily.ts';
import { hasLoan, LOAN_NAMES, loansOf, type Loan } from './loans.ts';
import type { AppState, Credit, IndiaItem, MonthData, Profile, UKDebt, UKItem } from './types.ts';

const n = (v: unknown) => Number(v) || 0;
const pos = (v: unknown) => Math.max(0, n(v));
const dayOf = (v: unknown, d = 1) => Math.min(31, Math.max(1, Math.round(n(v)) || d));
const name40 = (v: unknown) => String(v ?? '').trim().slice(0, 40);
const p2 = (x: number) => Math.round(x * 100) / 100;
const sum = <T>(L: T[], f: (x: T) => number) => L.reduce((t, x) => t + f(x), 0);
export const uid = () => 'x' + Math.random().toString(36).slice(2, 9);

function withProfile(s: AppState, fn: (p: Profile) => void): AppState {
  const p = JSON.parse(JSON.stringify(s.profile ?? {})) as Profile;
  fn(p);
  return { ...s, profile: p };
}
const put = <T extends { id: string }>(L: T[], x: T) => (L.some(y => y.id === x.id) ? L.map(y => (y.id === x.id ? x : y)) : [...L, x]);

// ── UK bills ──
export const billsOf = (p: Partial<Profile> | null | undefined): UKItem[] =>
  Array.isArray(p?.ukItems) ? p!.ukItems.filter(x => x?.id) : n(p?.bills) > 0 ? [{ id: 'bills', name: 'Bills', amt: n(p!.bills), day: 1, from: '', every: 1 }] : [];
const setBills = (p: Profile, L: UKItem[]) => {
  p.ukItems = L.filter(x => x.name?.trim() && n(x.amt) > 0);
  p.bills = sum(p.ukItems, x => n(x.amt) / (x.every || 1));   // the old app's total
};
export const saveBill = (s: AppState, b: UKItem) => withProfile(s, p => setBills(p, put(billsOf(p), b)));
export const removeBill = (s: AppState, id: string) => withProfile(s, p => setBills(p, billsOf(p).filter(x => x.id !== id)));
/** Keeps the original start when the cycle hasn't moved, so earlier months still show the bill. `month`: the calendar month it's next taken. */
export function billFrom(s: AppState, old: UKItem | undefined, every: number, day: number, month: string): string {
  if (every === 1) return old && +old.every === 1 ? old.from ?? '' : '';
  const key = monthKey({ ...s, months: {} }, `${month}-${String(day).padStart(2, '0')}`);   // bills go by the usual pay day (billsFor)
  if (old?.from && +old.every === every && old.from <= key) {
    let k = old.from;
    while (k < key) k = shiftKey(k, every);
    if (k === key) return old.from;
  }
  return key;
}

// ── India payments ──
/** As a list. Set-ups from before the loans list kept one total in `india`. */
export function indiaOf(p: Profile): IndiaItem[] {
  if (Array.isArray(p.indiaItems)) return p.indiaItems.filter(x => x?.id);
  const older = p.emi == null;
  return [{ id: 'family', name: 'Family & insurance', amt: n(older ? p.india : p.indiaOther ?? p.india), kind: 'cost' },
          { id: 'sip', name: 'SIPs', amt: older ? 0 : n(p.sip), kind: 'invest' }];
}
function setIndia(p: Profile, L: IndiaItem[]) {
  p.indiaItems = L;
  p.indiaOther = p.india = sum(L.filter(x => x.kind !== 'invest'), x => n(x.amt));
  p.sip = sum(L.filter(x => x.kind === 'invest'), x => n(x.amt));
}
export const saveIndia = (s: AppState, o: IndiaItem) => withProfile(s, p => setIndia(p, put(indiaOf(p),
  { ...indiaOf(p).find(x => x.id === o.id), ...o, name: name40(o.name) || 'India payment', amt: pos(o.amt), kind: o.kind === 'invest' ? 'invest' : 'cost', src: o.src === 'in' ? 'in' : 'uk', day: dayOf(o.day, 5) })));
export const removeIndia = (s: AppState, id: string) => withProfile(s, p => setIndia(p, indiaOf(p).filter(x => x.id !== id)));

// ── Loans and cards ──
export function saveLoan(s: AppState, key: string, o: Loan): AppState {
  if (!Object.hasOwn(LOAN_NAMES, key)) return s;
  return withProfile(s, p => {
    setIndia(p, indiaOf(p));   // first: the old totals are read from fields this changes
    const L = loansOf(p) as NonNullable<Profile['debts']>;
    L[key] = { ...L[key], name: name40(o.name), bal: pos(o.bal), emi: pos(o.emi), src: o.src === 'in' ? 'in' : 'uk', day: dayOf(o.day, 5) };
    p.debts = L;
    p.emi = sum(Object.keys(LOAN_NAMES), k => n(L[k].emi));
    p.cardBal = n(L.card.bal); p.plBal = n(L.personal.bal) + n(L.unsecured.bal);
    (p as Profile & { otherLoanBal?: number }).otherLoanBal = n(L.car.bal) + n(L.home.bal);
  });
}
export const removeLoan = (s: AppState, key: string) => saveLoan(s, key, { ...loansOf(s.profile ?? {})[key], bal: 0, emi: 0 });
export const freeLoans = (p: Profile) => Object.entries(loansOf(p)).filter(([k, x]) => Object.hasOwn(LOAN_NAMES, k) && !hasLoan(x)).map(([k]) => k);
export const saveDebt = (s: AppState, o: Omit<UKDebt, 'rate'> & { rate?: number | '' }) => withProfile(s, p => {
  const x = { ...p.ukDebts?.find(y => y.id === o.id), ...o, name: name40(o.name), bal: pos(o.bal), pay: pos(o.pay), day: dayOf(o.day), rate: pos(o.rate) || '' };
  p.ukDebts = put(p.ukDebts ?? [], x as UKDebt);
});
export const removeDebt = (s: AppState, id: string) => withProfile(s, p => { p.ukDebts = (p.ukDebts ?? []).filter(x => x.id !== id); });

// ── Money in ──
export const usualPayDay = (s: AppState, key: string) => periodRange({ ...s, months: {} }, key).start;
const noon = (d: string) => +new Date(d + 'T12:00');
/** Counted in hours, like monthKey() and the old app, so a date accepted here is one they use. */
export const paidOnOk = (s: AppState, key: string, d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Math.abs(noon(d) - noon(usualPayDay(s, key))) <= 15 * 864e5;
export function saveMonth(s: AppState, key: string, o: { salary: unknown; carry: unknown; paidOn: string }): AppState {
  const m: MonthData = { ...s.months?.[key], salary: pos(o.salary), carry: n(o.carry) };
  delete m.paidOn;
  if (paidOnOk(s, key, o.paidOn) && o.paidOn !== usualPayDay(s, key)) m.paidOn = o.paidOn;
  return { ...s, months: { ...s.months, [key]: m } };
}
/** Pay that came before its month began: what was left just before it, so that the balance after saving is the balance before plus the
 *  pay. Spending and bills dated from `paidOn` on move to the new month, so they are added back here. */
export function earlyCarry(s: AppState, key: string, paidOn: string, fx: number, today: string, estPay: number): number {
  const { paidOn: _, ...m } = s.months?.[key] ?? {}, before = { ...s, months: { ...s.months, [key]: m } };
  const after = saveMonth(s, key, { salary: 1, carry: 0, paidOn });
  return p2(balance(before, shiftKey(key, -1), fx, today, estPay).bank - (balance(after, key, fx, today, 0).bank - 1));
}
/** The pay date of a month already saved was changed: spending and bills move between the months, so what was left moves with them
 *  and the balance stays as it was. */
export function movedCarry(s: AppState, key: string, paidOn: string, fx: number, today: string): number {
  const m = s.months?.[key], bank = (x: AppState) => balance(x, key, fx, today, 0).bank;
  return p2(n(m?.carry) + bank(s) - bank(saveMonth(s, key, { salary: m?.salary, carry: m?.carry, paidOn })));
}
export const creditsIn = (s: AppState, key: string): Credit[] =>
  (s.credits ?? []).filter(c => c?.date && monthKey(s, c.date) === key).sort((a, b) => b.date.localeCompare(a.date) || n(b.created) - n(a.created));
/** Entries before the first day of tracking aren't counted, so that day moves back if needed, and is fixed if it was never saved. */
export function saveCredit(s: AppState, c: Credit, today: string): AppState {
  const min = addDays(today, -366), date = !/^\d{4}-\d{2}-\d{2}$/.test(c.date) || c.date > today ? today : c.date < min ? min : c.date;
  const start = s.items.reduce((d, x) => (x.date < d ? x.date : d), s.startDate || today);
  return { ...s, startDate: date < start ? date : start, credits: put(s.credits ?? [], { ...c, date, amt: p2(pos(c.amt)), note: String(c.note ?? '').trim().slice(0, 60), created: c.created ?? Date.now() }) };
}
export const removeCredit = (s: AppState, id: string): AppState => ({ ...s, credits: (s.credits ?? []).filter(x => x?.id !== id) });

// ── Budgets ──
type Cat = { k: string; label: string; budget: number };
export function saveBudgets(s: AppState, L: Cat[]): AppState {
  const cats = L.map(c => ({ ...(s.cats as unknown as Cat[] | null)?.find(x => x.k === c.k), k: c.k, label: c.label, budget: pos(c.budget) }));
  return { ...withProfile(s, p => { p.everyday = sum(cats, c => c.budget); }), cats: cats as unknown as AppState['cats'] };
}

// ── Spending as a spreadsheet ──
const cell = (v: unknown) => { const t = String(v ?? ''), x = /^\s*[=+\-@]/.test(t) && !/^-[\d.,]+$/.test(t) ? "'" + t : t; return /[",\n\r]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
export function spendingCsv(s: AppState, key: string | null, labels: Record<string, string>, fx: number): string {
  const L = s.items.filter(x => !key || monthKey(s, x.date) === key).sort((a, b) => a.date.localeCompare(b.date));
  return [['Date', 'What', 'Category', 'Amount (GBP)', 'Approx INR', 'Repeating'],
    ...L.map(x => [x.date, x.note ?? '', labels[x.cat] ?? x.cat, n(x.amt).toFixed(2), Math.round(n(x.amt) * fx), x.rid ? 'Yes' : ''])].map(r => r.map(cell).join(',')).join('\n');
}
