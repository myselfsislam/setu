// ISA read path (eager): allowance, return, validation. Architecture §7.1, ADR-005.
// The writers live in ./isaWrite.ts, imported ONLY by the lazy IsaSheet, so they stay out of the eager chunk
// (bundlers split by module, not by export).
import type { DatedAmount, Holding, IsaAllowance, IsaFieldError, IsaFieldsPatch, IsaReturn, TaxYear } from '../types.ts';
import { BOUNDS } from '../safety.ts';
import { taxYearOf } from './taxYear.ts';
import { rulesFor } from './isaRules.ts';

export const isIsa = (h: Holding): boolean => h.cty === 'uk' && (h.type === 'isa' || h.type === 'cashisa');
/** Legacy live-linked ISAs (src etf|stk) are read-only in Svelte: "Edit in full app". */
export const isLinked = (h: Holding): boolean => h.src === 'mf' || h.src === 'etf' || h.src === 'stk';

const inYear = (d: string, ty: TaxYear) => d >= ty.start && d <= ty.end;
const sumIn = (L: readonly DatedAmount[] | undefined, ty: TaxYear) =>
  (Array.isArray(L) ? L : []).reduce((t, c) => t + (Array.isArray(c) && inYear(String(c[0]), ty) ? +c[1] || 0 : 0), 0);

/** used = contrib tuples + legacy tx purchases dated inside the tax year (both ends bounded). isaXfer never counts.
 *  `moved`: the day they moved to the UK. If that's in this tax year, an ISA with nothing listed must have been paid in since, so its balance counts. */
export function isaAllowance(holdings: readonly Holding[], today: string, moved = ''): IsaAllowance {
  const year = taxYearOf(today), rules = rulesFor(year.label);
  let usedCash = 0, usedSns = 0;
  for (const h of holdings) {
    if (!h || !isIsa(h)) continue;
    const tx = Array.isArray(h.tx) ? h.tx : [], listed = h.contrib?.length || h.isaXfer?.length || tx.length;
    const u = listed ? sumIn(h.contrib, year) + sumIn(tx.map(x => [x?.d, x?.amt]), year) : inYear(moved, year) ? +h.value || 0 : 0;
    if (h.type === 'cashisa') usedCash += u; else usedSns += u;
  }
  const used = usedCash + usedSns;
  return { year, rules, used, usedCash, usedSns, left: Math.max(0, rules.overall - used), over: Math.max(0, used - rules.overall) };
}

/** ADR-005 rule 3: `paid` is the ONLY basis; null when paid <= 0 (parity with Wealth.svelte gainTxt). */
export function isaReturn(h: Holding): IsaReturn | null {
  const paid = +h.paid || 0;
  if (!(paid > 0)) return null;
  const gain = (+h.value || 0) - paid;
  return { basis: paid, gain, pct: (gain / paid) * 100 };
}

/** ISA-9 / SEC-D5: amount in (0, 1,000,000]; date in [2000-01-01, today + 1 year]. */
export function validateContribution(d: string, amt: number, today: string): 'amount' | 'date' | null {
  if (!Number.isFinite(amt) || amt <= 0 || amt > BOUNDS.isaAmountMax) return 'amount';
  const max = `${+today.slice(0, 4) + 1}${today.slice(4)}`;
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d) || d < '2000-01-01' || d > max) return 'date';
  return null;
}

const finiteNonNeg = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
export const inValueBounds = (n: unknown): n is number => finiteNonNeg(n) && n <= BOUNDS.valueMax;

/** Q11: field-level check for the editor's scalar fields (no throw). null = valid. Blank (null) is valid. */
export function validateIsaFields(p: IsaFieldsPatch): IsaFieldError | null {
  if (p.value !== undefined && !inValueBounds(p.value)) return 'value';
  if (p.totalPaidIn !== undefined && p.totalPaidIn !== null && !inValueBounds(p.totalPaidIn)) return 'paid';
  if (p.aer !== undefined && p.aer !== null && !(finiteNonNeg(p.aer) && p.aer <= 100)) return 'aer';
  return null;
}
