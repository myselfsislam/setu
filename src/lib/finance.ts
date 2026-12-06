import type { AppState, BankParts, BillLine, Nudge, Profile } from './types';

// ── Month key ────────────────────────────────────────────────────────────────

export function payDay(state: AppState): number {
  return Math.min(31, Math.max(1, parseInt(String((state.profile ?? {}).payday ?? 1), 10) || 1));
}

export function mKey(state: AppState, d?: Date): string {
  const date = d ?? new Date();
  let y = date.getFullYear(), m = date.getMonth();
  const pd = payDay(state);
  if (date.getDate() < Math.min(pd, daysInMonth(y, m))) { m--; if (m < 0) { m = 11; y--; } }
  return `${y}-${String(m + 1).padStart(2, '0')}`;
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
    tax = 0;
    const bands = [[2_306, 0.19], [13_991, 0.20], [31_092, 0.21], [62_430, 0.42], [Infinity, 0.47]] as [number, number][];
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
  const v = p.pension;
  if (!v) return 0;
  const n = +v;
  if (!isNaN(n)) return n;
  return 0;
}

/** Monthly GBP equivalent for a bill at current FX rate */
export function billGBP(amt: number, cur: 'gbp' | 'inr', every: string, fx: number): number {
  const monthly = every === 'quarter' ? amt / 3 : every === 'year' ? amt / 12 : amt;
  return cur === 'inr' ? monthly / fx : monthly;
}

/** Total monthly GBP paid from UK money (bills + debts) */
export function totalUKBills(state: AppState, fx: number): number {
  const p = state.profile;
  if (!p) return 0;
  let total = 0;
  total += +(p.rent || 0);
  for (const item of p.ukItems ?? []) {
    total += billGBP(item.amt, 'gbp', item.every, fx);
  }
  for (const item of p.indiaItems ?? []) {
    if (item.src === 'uk') total += billGBP(item.amt, 'inr', item.every, fx);
  }
  for (const debt of p.ukDebts ?? []) {
    total += +(debt.pay || 0);
  }
  return total;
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
  const th = takeHome(p.salary ?? 0, penPct(p), p.scot);
  const sal = monthData?.salary ?? th.month;
  const carry = monthData?.carry ?? 0;

  // Spending items for this month
  const monthItems = state.items.filter(x => mKeyFromStr(state, x.date) === vm);
  const isInv = (cat: string) => cat === 'invest' || cat === 'pension';
  const spent = monthItems.filter(x => !isInv(x.cat)).reduce((a, x) => a + (+(x.amt) || 0), 0);
  const inv = monthItems.filter(x => isInv(x.cat)).reduce((a, x) => a + (+(x.amt) || 0), 0);
  const adj = +((state.bankAdj ?? {})[vm] || 0);

  // Bills — simplified: use total paid UK bills
  const paid = totalUKBills(state, fx);
  const paidList: BillLine[] = [];
  const unpaidList: BillLine[] = [];

  // Build bill lines for display
  for (const item of p.ukItems ?? []) {
    const line: BillLine = {
      c: { name: item.name, key: 'uk:' + item.id, amt: item.amt, cur: 'gbp', every: item.every },
      amt: billGBP(item.amt, 'gbp', item.every, fx),
      paid: true,
      applies: true,
    };
    paidList.push(line);
  }
  for (const debt of p.ukDebts ?? []) {
    if (debt.pay) {
      paidList.push({
        c: { name: debt.name || debt.type, key: 'debt:' + debt.id, amt: debt.pay, cur: 'gbp', every: 'month' },
        amt: debt.pay,
        paid: true,
        applies: true,
      });
    }
  }

  const bank = sal + carry - paid - spent - inv + adj;

  return { sal, estimated, carry, other: 0, moneyIn: sal + carry, paid, paidList, unpaidList, spent, inv, adj, bank };
}

// ── Nudges ────────────────────────────────────────────────────────────────────

export function computeNudges(state: AppState, vm: string, fx: number): Nudge[] {
  const p = state.profile;
  const out: Nudge[] = [];
  if (!p) return out;

  const B = bankParts(state, vm, fx);
  const dismissed = new Set(state.dismissedNudges ?? []);

  // Emergency fund
  const ukCosts = B.paid + B.spent;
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
