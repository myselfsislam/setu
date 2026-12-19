import type { AppState, BankParts, BillLine, IndiaItem, Nudge, Profile } from './types';

// ── Month key ────────────────────────────────────────────────────────────────

export function payDay(state: AppState): number {
  return Math.min(31, Math.max(1, parseInt(String((state.profile ?? {}).payday ?? 1), 10) || 1));
}

export function mKey(state: AppState, d?: Date): string {
  const date = d ?? new Date();
  let y = date.getFullYear(), m = date.getMonth();
  const pd = payDay(state);
  if (date.getDate() < Math.min(pd, daysInMonth(y, m))) { m--; if (m < 0) { m = 11; y--; } }
  const k = `${y}-${String(m + 1).padStart(2, '0')}`;
  // Salary that arrived early or late moves the start of that month
  const noon = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  const next = paidOn(state, addMonths(k, 1)), cur = paidOn(state, k);
  if (next && next <= noon) return addMonths(k, 1);
  if (cur && cur > noon) return addMonths(k, -1);
  return k;
}

function normalStart(state: AppState, vm: string): Date {
  const [y, m] = vm.split('-').map(Number);
  return new Date(y, m - 1, Math.min(payDay(state), daysInMonth(y, m - 1)), 12);
}

/** The day salary really arrived for this month, if entered and within 15 days of pay day */
function paidOn(state: AppState, vm: string): Date | null {
  const po = state.months?.[vm]?.paidOn;
  if (!po || !/^\d{4}-\d{2}-\d{2}$/.test(po)) return null;
  const d = new Date(po + 'T12:00');
  return Math.abs(+d - +normalStart(state, vm)) <= 15 * 864e5 ? d : null;
}

export function mKeyFromStr(state: AppState, s: string): string {
  return mKey(state, new Date(s + 'T12:00'));
}

function daysInMonth(y: number, m: number): number {
  return new Date(y, m + 1, 0).getDate();
}

/** Add months to a YYYY-MM key */
export function addMonths(key: string, n: number): string {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// ── UK take-home pay ─────────────────────────────────────────────────────────

export function takeHome(grossAnnual: number, pensionPct = 0, scot = false): { annual: number; month: number } {
  const g = +grossAnnual || 0;
  let pa = 12_570;
  if (g > 100_000) pa = Math.max(0, 12_570 - (g - 100_000) / 2);
  const penAmt = Math.max(0, Math.min(g, 50_270) - 6_240) * (pensionPct / 100);
  const ti = Math.max(0, g - penAmt - pa);

  let tax: number;
  if (scot) {
    tax = 0;   // band widths, 2026/27: gov.uk/scottish-income-tax
    const bands = [[3_967, 0.19], [12_989, 0.20], [14_136, 0.21], [31_338, 0.42], [62_710, 0.45], [Infinity, 0.48]] as [number, number][];
    let rem = ti;
    for (const [bw, rate] of bands) { const t = Math.min(rem, bw); tax += t * rate; rem -= t; if (rem <= 0) break; }
  } else {
    const basic = Math.max(0, Math.min(ti, 37_700)) * 0.20;
    const higher = Math.max(0, Math.min(ti - 37_700, 125_140 - 37_700)) * 0.40;
    const addl = Math.max(0, ti - 125_140) * 0.45;
    tax = basic + higher + addl;
  }

  const niEarnings = Math.max(0, Math.min(g, 50_270) - 12_570);
  const niHigher = Math.max(0, g - 50_270);
  const ni = niEarnings * 0.08 + niHigher * 0.02;
  const annual = g - tax - ni - penAmt;
  return { annual, month: annual / 12 };
}

// ── Bill commitments ──────────────────────────────────────────────────────────

function penPct(p: Profile): number {
  return p.pension == null || p.pension === '' ? 5 : +p.pension || 0;   // left blank: assume 5%, as Settings says
}

/** The old app saves this as the text 'true' or 'false' */
export function isScot(p: Profile): boolean {
  return String(p.scot) === 'true';
}

// Regular payments. Same list and keys as commitments() in legacy.html, so a bill marked paid in one app is paid in the other.
interface Regular { key: string; name: string; amt: number; cur: 'gbp' | 'inr'; day: number; every: number; from: string; grp: 'uk' | 'in'; src?: 'uk' | 'in' }
const LOANS = { card: 'Credit card', personal: 'Personal loan', car: 'Car loan', home: 'Home loan', unsecured: 'Unsecured loan' };

/** India payments as a list. Older set-ups saved only the monthly totals. */
export function indiaItemsOf(p: Profile): IndiaItem[] {
  if (Array.isArray(p.indiaItems)) return p.indiaItems.filter(x => x && x.id);
  const older = p.emi == null;
  return [{ id: 'family', name: 'Family & insurance', amt: +((older ? p.india : p.indiaOther) || 0), kind: 'cost' },
          { id: 'sip', name: 'SIPs', amt: older ? 0 : +(p.sip || 0), kind: 'invest' }];
}

/** Change the monthly India total (not SIPs): the difference goes to the first items that can take it. */
export function setIndiaTotal(p: Profile, total: number): void {
  const items = indiaItemsOf(p).map(x => ({ ...x }));
  const costs = items.filter(x => x.kind !== 'invest');
  let diff = total - costs.reduce((a, x) => a + (+x.amt || 0), 0);
  if (Math.abs(diff) >= 0.5) {
    if (!costs.length) { const x = { id: 'family', name: 'Family & insurance', amt: 0, kind: 'cost' }; items.push(x); costs.push(x); }
    for (const x of costs) {
      const next = Math.max(0, (+x.amt || 0) + diff);
      diff -= next - (+x.amt || 0); x.amt = next;
      if (Math.abs(diff) < 0.5) break;
    }
  }
  p.indiaItems = items;
}

function regulars(p: Profile): Regular[] {
  const out: Regular[] = [];
  const add = (r: Regular) => { if (r.amt > 0) out.push(r); };
  add({ key: 'rent', name: 'Rent', amt: +(p.rent || 0), cur: 'gbp', day: +(p.rentDay || 1), every: 1, from: p.rentFrom || '', grp: 'uk' });
  const uk = Array.isArray(p.ukItems) ? p.ukItems.filter(x => x && x.id) : [{ id: 'bills', name: 'Bills', amt: +(p.bills || 0), day: 1, every: 1 as const, from: '' }];
  for (const x of uk) add({ key: 'uk:' + x.id, name: x.name, amt: +x.amt, cur: 'gbp', day: +(x.day || 1), every: [3, 6, 12].includes(+x.every) ? +x.every : 1, from: x.from || '', grp: 'uk' });
  for (const x of p.ukDebts ?? []) add({ key: 'ukd:' + x.id, name: x.name || 'UK debt', amt: +(x.pay || 0), cur: 'gbp', day: +(x.day || 1), every: 1, from: '', grp: 'uk' });
  // loans in India; before the list existed there was one total
  const loans: NonNullable<Profile['debts']> = p.debts ?? (p.emi ? { [p.plBal ? 'personal' : 'car']: { emi: p.emi } } : {});
  for (const [k, label] of Object.entries(LOANS)) {
    const x = loans[k] ?? {};
    add({ key: 'debt:' + k, name: x.name?.trim() || label, amt: +(x.emi || 0), cur: 'inr', day: +(x.day || 5), every: 1, from: x.from || '', grp: 'in', src: x.src === 'in' ? 'in' : 'uk' });
  }
  for (const x of indiaItemsOf(p)) add({ key: 'item:' + x.id, name: x.name || (x.kind === 'invest' ? 'SIP / Investment' : 'India expense'), amt: +x.amt, cur: 'inr', day: +(x.day || 5), every: 1, from: x.from || '', grp: 'in', src: x.src === 'in' ? 'in' : 'uk' });
  return out;
}

const fromUK = (c: { grp: string; src?: string }) => c.grp === 'uk' || c.src !== 'in';

/** What bills from UK money cost in an average month: yearly and quarterly ones are spread out */
export function totalUKBills(state: AppState, fx: number): number {
  return state.profile ? regulars(state.profile).filter(fromUK).reduce((a, c) => a + (c.cur === 'inr' ? c.amt / fx : c.amt) / c.every, 0) : 0;
}

/** Brings data last saved by older versions up to date, as the old app does when it opens. True if anything changed. */
export function upgrade(s: AppState): boolean {
  let changed = false;
  const p = s.profile;
  // Repeating spending became bills. If this month's was already logged as spending, the bill starts next month.
  if (p && s.recur?.length) {
    const cur = mKey(s);
    p.ukItems = Array.isArray(p.ukItems) ? p.ukItems : +(p.bills || 0) > 0 ? [{ id: 'bills', name: 'Bills', amt: +p.bills!, day: 1, every: 1, from: '' }] : [];
    for (const r of s.recur) {
      if (!(+r.amt > 0) || p.ukItems.some(x => x.id === 'rec-' + r.id)) continue;
      const logged = s.items.some(x => x.rid === r.id && mKeyFromStr(s, x.date) === cur);
      p.ukItems.push({ id: 'rec-' + r.id, name: (r.name || 'Regular payment').slice(0, 40), amt: +r.amt, day: Math.min(31, Math.max(1, +(r.day || 1))), every: 1, from: logged ? addMonths(cur, 1) : '' });
    }
    s.recur = []; changed = true;
  }
  // India bills were marked paid under other names for a while. The old app's mark wins if there are both.
  for (const month of Object.values(s.pay ?? {})) {
    for (const k of Object.keys(month ?? {})) {
      const m = /^(?:in|inv):(.+)$/.exec(k);
      if (!m) continue;
      month['item:' + m[1]] ??= month[k]; delete month[k]; changed = true;
    }
  }
  return changed;
}

/** Tracking starts on the set-up day, or on the earliest spend if that is older */
function startDay(state: AppState): string {
  return state.items.reduce((d, x) => (x?.date && x.date < d ? x.date : d), state.startDate || new Date().toISOString().slice(0, 10));
}

// ── bankParts ─────────────────────────────────────────────────────────────────

export function bankParts(state: AppState, vm: string, fx: number): BankParts {
  const p = state.profile;
  if (!p) {
    return { sal: 0, estimated: true, carry: 0, other: 0, moneyIn: 0, paid: 0, paidList: [], unpaidList: [], spent: 0, inv: 0, adj: 0, bank: 0 };
  }

  // Salary
  const monthData = (state.months ?? {})[vm];
  const estimated = !monthData?.salary;
  const th = takeHome(p.salary ?? 0, penPct(p), isScot(p));
  const sal = +(monthData?.salary || 0) || th.month;
  const carry = +(monthData?.carry || 0);
  const from = startDay(state);
  const other = (state.credits ?? []).filter(x => x && x.date >= from && mKeyFromStr(state, x.date) === vm)
    .reduce((a, x) => a + (+x.amt || 0), 0);

  // Spending items for this month
  const monthItems = state.items.filter(x => mKeyFromStr(state, x.date) === vm);
  const isInv = (cat: string) => cat === 'invest' || cat === 'pension';
  const spent = monthItems.filter(x => !isInv(x.cat)).reduce((a, x) => a + (+(x.amt) || 0), 0);
  const inv = monthItems.filter(x => isInv(x.cat)).reduce((a, x) => a + (+(x.amt) || 0), 0);
  const adj = +((state.bankAdj ?? {})[vm] || 0);

  // Only what has left the bank: bills of this month that are paid, including India bills sent from UK pay
  const ukMoney = billsFor(state, vm, fx).filter(fromUK);
  const line = (b: Commitment): BillLine => ({
    c: { name: b.name, key: b.key, amt: b.amt, cur: b.cur, every: String(b.every) }, amt: b.amtGBP, paid: b.paid, applies: true,
  });
  const paidList = ukMoney.filter(b => b.paid).map(line);
  const unpaidList = ukMoney.filter(b => !b.paid).map(line);
  const paid = paidList.reduce((a, b) => a + b.amt, 0);

  const moneyIn = sal + carry + other;
  const bank = moneyIn - paid - spent - inv + adj;

  return { sal, estimated, carry, other, moneyIn, paid, paidList, unpaidList, spent, inv, adj, bank };
}

// ── Bill commitment list for a month ─────────────────────────────────────────

export interface Commitment {
  key: string;
  name: string;
  amt: number;       // in source currency
  amtGBP: number;   // GBP equivalent
  cur: 'gbp' | 'inr';
  day: number;       // day of month due
  every: number;     // 1 = monthly, 3 = quarterly, 6 = biannual, 12 = annual
  grp: 'uk' | 'in';
  src?: 'uk' | 'in'; // India bills: paid from UK pay, or from an Indian account
  from: string;
  paid: boolean;
  due: string;       // YYYY-MM-DD
  manual: boolean;   // was toggled by user
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function periodBounds(state: AppState, vm: string): { start: Date; end: Date } {
  const start = (k: string) => paidOn(state, k) ?? normalStart(state, k);
  const next = start(addMonths(vm, 1));
  return { start: start(vm), end: new Date(next.getFullYear(), next.getMonth(), next.getDate() - 1, 23) };
}

function dueInMonth(state: AppState, vm: string, day: number): string {
  const { start, end } = periodBounds(state, vm);
  for (let k = 0; k < 2; k++) {
    const ref = k === 0 ? start : new Date(start.getFullYear(), start.getMonth() + 1, 1);
    const dim = daysInMonth(ref.getFullYear(), ref.getMonth());
    const d = new Date(ref.getFullYear(), ref.getMonth(), Math.min(day, dim), 12);
    if (d >= new Date(start.getFullYear(), start.getMonth(), start.getDate()) &&
        d <= new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23)) {
      return isoDate(d);
    }
  }
  return isoDate(start);
}

function mDiff(a: string, b: string): number {
  const [ay, am] = a.split('-').map(Number);
  const [by, bm] = b.split('-').map(Number);
  return (by - ay) * 12 + (bm - am);
}

function cApplies(c: { from: string; every: number }, vm: string): boolean {
  if (!c.from || vm >= c.from) {
    if (c.every <= 1) return true;
    const base = c.from || vm;
    const diff = mDiff(base.slice(0, 7), vm);
    return diff >= 0 && diff % c.every === 0;
  }
  return false;
}

export function billsFor(state: AppState, vm: string, fx: number): Commitment[] {
  const p = state.profile;
  if (!p) return [];
  const pay = state.pay ?? {};
  const monthPay = pay[vm] ?? {};
  const today = new Date().toISOString().slice(0, 10);
  const autoPaid = p.autoPaid !== false;

  function resolve(key: string, c: Regular): Commitment {
    const due = dueInMonth(state, vm, c.day);
    const override = monthPay[key];
    const amtGBP = c.cur === 'inr' ? (override?.amt ?? c.amt) / fx : (override?.amt ?? c.amt);
    const paid = override
      ? override.st === 'paid'
      : autoPaid && due <= today;
    return {
      key, name: c.name, amt: c.amt, amtGBP, cur: c.cur,
      day: c.day, every: c.every, grp: c.grp, src: c.src, from: c.from,
      paid, due, manual: !!override,
    };
  }

  const skipped = state.skip?.[vm] ?? {};
  return regulars(p).filter(c => cApplies(c, vm) && !skipped[c.key]).map(c => resolve(c.key, c));
}

/** Bills left out of this month ("not counted this month"), so they can be counted again */
export function skippedFor(state: AppState, vm: string): { key: string; name: string }[] {
  const skipped = state.skip?.[vm] ?? {};
  return state.profile ? regulars(state.profile).filter(c => skipped[c.key] && cApplies(c, vm)) : [];
}

export function toggleBillPaid(state: AppState, vm: string, key: string, currentPaid: boolean, amt: number): AppState {
  const pay = { ...(state.pay ?? {}) };
  pay[vm] = { ...(pay[vm] ?? {}) };
  if (currentPaid) {
    pay[vm][key] = { st: 'unpaid' };
  } else {
    pay[vm][key] = { st: 'paid', amt };
  }
  return { ...state, pay };
}

// ── Nudges ────────────────────────────────────────────────────────────────────

export function computeNudges(state: AppState, vm: string, fx: number): Nudge[] {
  const p = state.profile;
  const out: Nudge[] = [];
  if (!p) return out;

  const B = bankParts(state, vm, fx);
  const dismissed = new Set(state.dismissedNudges ?? []);

  // Emergency fund
  const ukCosts = totalUKBills(state, fx) + B.spent;
  const efTarget = (p.efMonths ?? 4) * ukCosts;
  const savings = +(p.inBalance ?? 0) / fx;
  if (!dismissed.has('ef') && savings < efTarget * 0.8) {
    out.push({
      id: 'ef',
      tone: 'indigo',
      icon: 'shield',
      title: savings > 0 ? `Savings cover ${Math.round(savings / Math.max(1, ukCosts))} months` : 'No emergency savings yet',
      body: `Aim for ${p.efMonths ?? 4} months of costs. That’s about £${Math.round(efTarget).toLocaleString('en-GB')}.`,
      cta: 'See plan',
      action: 'tab:plan',
    });
  }

  // Card debt
  if (!dismissed.has('card') && +(p.cardBal ?? 0) > 0) {
    out.push({
      id: 'card',
      tone: 'rani',
      icon: 'card',
      title: 'Pay off the credit card first',
      body: 'Card interest in India can be 36–45% a year. Clearing it saves you the most money.',
      cta: 'See plan',
      action: 'tab:plan',
    });
  }

  // Rent ratio
  const rent = +(p.rent ?? 0);
  if (!dismissed.has('rent') && rent > 0 && B.sal > 0) {
    const rs = rent / B.sal;
    if (rs > 0.4) {
      out.push({
        id: 'rent',
        tone: 'marigold',
        icon: 'home',
        title: `Rent is ${Math.round(rs * 100)}% of your pay`,
        body: 'A common aim is about a third of your pay. Worth checking before your next renewal.',
        cta: 'Review setup',
        action: 'tab:settings',
      });
    }
  }

  return out;
}

// ── Time in the UK ───────────────────────────────────────────────────────────

const DAYMS = 864e5;
function dNum(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAYMS);
}
function todayNum(): number {
  const t = new Date();
  return Math.round(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / DAYMS);
}

export interface UkTime {
  moved: string;
  days: number;       // days since the move date
  years: number;
  months: number;
  away: number;       // whole days outside the UK (leave/return days count as in the UK)
  inUK: number;       // days - away
  ilrApply: Date | null; // earliest ILR application date (qualifying date − 28 days)
}

/** Days since moving to the UK, mirroring the legacy ILR tracker's rules. */
export function ukTime(state: AppState): UkTime | null {
  const moved = state.profile?.moved || state.ilr?.from;
  if (!moved || !/^\d{4}-\d{2}-\d{2}$/.test(moved)) return null;
  const st = dNum(moved), tn = todayNum();
  const days = Math.max(0, tn - st);
  let away = 0;
  for (const t of state.ilr?.trips ?? []) {
    if (!t || !/^\d{4}-\d{2}-\d{2}$/.test(t.out || '')) continue;
    const o = dNum(t.out);
    if (o > tn) continue;
    const end = t.back ? Math.min(dNum(t.back), tn + 1) : tn + 1;
    away += Math.max(0, end - o - 1);
  }
  const from = new Date(moved + 'T12:00'), now = new Date();
  let months = (now.getFullYear() - from.getFullYear()) * 12 + now.getMonth() - from.getMonth();
  if (now.getDate() < from.getDate()) months--;
  months = Math.max(0, months);
  const ilrFrom = state.ilr?.from || moved;
  const yrs = +(state.ilr?.years ?? 5) || 5;
  const [fy, fm, fd] = ilrFrom.split('-').map(Number);
  const ilrApply = new Date(Date.UTC(fy + yrs, fm - 1, fd) - 28 * DAYMS);
  return { moved, days, years: Math.floor(months / 12), months: months % 12, away, inUK: Math.max(0, days - away), ilrApply };
}
