// Per-tax-year ISA rules (architecture §7.1, AC ISA-4). DATA, not code: changing a limit is a one-line edit.
// The planned £12k cash cap was scrapped on 2026-10-28; `cashCap` stays in the model so a future cap needs no schema change.
import type { IsaRules } from '../types.ts';

export const ISA_RULES: Readonly<Record<string, IsaRules>> = Object.freeze({
  '2024-25': { overall: 20_000, cashCap: null, confirmed: true },
  '2025-26': { overall: 20_000, cashCap: null, confirmed: true },
  '2026-27': { overall: 20_000, cashCap: null, confirmed: true },
  '2027-28': { overall: 20_000, cashCap: null, confirmed: true },
});

/** Unknown year -> the last known rules, flagged `confirmed: false` so the UI can say so. */
export function rulesFor(label: string): IsaRules {
  const known = ISA_RULES[label];
  if (known) return known;
  const last = Object.keys(ISA_RULES).sort().pop()!;
  return { ...ISA_RULES[last], confirmed: false };
}
