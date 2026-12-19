// Pure holding-list edits (UX Q2, SEC-D11). Untouched holdings pass through by reference.
import type { AssetClass, Holding } from '../types.ts';

export function deleteHolding(holdings: readonly Holding[], id: string): { holdings: Holding[]; removed: Holding | null } {
  const removed = holdings.find(h => h.id === id) ?? null;
  return { holdings: removed ? holdings.filter(h => h !== removed) : [...holdings], removed };
}

/** "Remove INDmoney holdings": removes src==='indmoney' only. */
export function removeIndmoney(holdings: readonly Holding[]): { holdings: Holding[]; removed: number } {
  const out = holdings.filter(h => h.src !== 'indmoney');
  return { holdings: out, removed: holdings.length - out.length };
}

/** Random id for a new holding (import rows, new ISAs). randomUUID needs a secure context; GitHub Pages and localhost are. */
export const newHoldingId = (): string => globalThis.crypto?.randomUUID?.() ?? 'x' + Math.random().toString(36).slice(2, 11);

/** Display label per asset class (Wealth INDmoney group, import preview). */
export const AC_LABEL: Readonly<Record<AssetClass, string>> = { in_stock: 'Indian stocks', in_mf: 'Mutual funds', us_stock: 'US stocks', in_other: 'Other' };
