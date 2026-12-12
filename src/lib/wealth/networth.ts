// Combined net worth (architecture §7.2, NW-1..NW-6). The single source for every total any view shows (NW-4).
// Formula unchanged from Wealth.svelte on main: gbp = ukVal + inVal / fx.
import type { Holding, NetWorth } from '../types.ts';
import { isIsa } from './isa.ts';

/** Same normalisation as Wealth.svelte on main: cty defaults to 'uk', value/paid coerced with `+x || 0`. */
export function normalise(raw: unknown): Holding[] {
  return (Array.isArray(raw) ? raw : [])
    .filter((h): h is Holding => !!h && typeof h === 'object')
    .map(h => ({ ...h, cty: h.cty === 'in' ? 'in' : 'uk', value: +h.value || 0, paid: +h.paid || 0 }));
}

export function netWorth(raw: unknown, fxIn: number): NetWorth {
  const H = normalise(raw), fx = fxIn || 1;
  let inValInr = 0, ukValGbp = 0, indmoney = 0, isa = 0;
  for (const h of H) {
    if (h.cty === 'in') inValInr += h.value; else ukValGbp += h.value;
    if (h.src === 'indmoney') indmoney += h.cty === 'in' ? h.value / fx : h.value;
    if (isIsa(h)) isa += h.value;
  }
  const gbp = ukValGbp + inValInr / fx; // unchanged formula
  return {
    fx, gbp, inr: gbp * fx, inValInr, ukValGbp,
    bySource: { indmoney, isa, other: gbp - indmoney - isa },
    byCountry: { in: inValInr / fx, uk: ukValGbp },
  };
}
