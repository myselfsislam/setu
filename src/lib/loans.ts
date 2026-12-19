import type { Profile } from './types.ts';

export const LOAN_NAMES: Record<string, string> = { card: 'Credit card', personal: 'Personal loan', car: 'Car loan', home: 'Home loan', unsecured: 'Unsecured loan' };
export type Loan = NonNullable<Profile['debts']>[string];
const n = (v: unknown) => Number(v) || 0;

/** Loans in India, one of each kind. Older set-ups saved only totals; the old app spreads them the same way. */
export function loansOf(p: Profile): Record<string, Loan> {
  const old = p as Profile & { otherLoanBal?: number; debt?: string; debtINR?: number }, d = p.debts;
  const out = Object.fromEntries(Object.keys(LOAN_NAMES).map(k => [k, { bal: 0, emi: 0, ...d?.[k] }])) as Record<string, Loan>;
  if (d) return { ...d, ...out };
  if (p.emi == null && old.debt) {   // the oldest set-ups: one debt, either a card or a loan
    if (old.debt === 'card') out.card.bal = n(old.debtINR); else if (old.debt === 'loan') out.personal.bal = n(old.debtINR);
    return out;
  }
  out.card.bal = n(p.cardBal); out.personal.bal = n(p.plBal); out.car.bal = n(old.otherLoanBal);
  (out.personal.bal ? out.personal : out.car).emi = n(p.emi);
  return out;
}
export const hasLoan = (x: Loan): boolean => n(x.bal) + n(x.emi) > 0;
