// Pure holding-list edits (UX Q2, SEC-D11). Untouched holdings pass through by reference.
import type { Holding } from '../types.ts';

export function deleteHolding(holdings: readonly Holding[], id: string): { holdings: Holding[]; removed: Holding | null } {
  const removed = holdings.find(h => h.id === id) ?? null;
  return { holdings: removed ? holdings.filter(h => h !== removed) : [...holdings], removed };
}

/** "Remove INDmoney holdings": removes src==='indmoney' only. */
export function removeIndmoney(holdings: readonly Holding[]): { holdings: Holding[]; removed: number } {
  const out = holdings.filter(h => h.src !== 'indmoney');
  return { holdings: out, removed: holdings.length - out.length };
}
