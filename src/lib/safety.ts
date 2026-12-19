// SEC-D3 / SEC-D4 / SEC-D5 (threat-model §8, architecture §6.4). Pure, eager, shared by store, import and the ISA writers.

// C0/C1 controls, bidi overrides/isolates U+202A-202E and U+2066-2069, zero-width U+200B-200D and U+FEFF.
const UNSAFE_CHARS = /[\u0000-\u001F\u007F-\u009F‪-‮⁦-⁩​-‍﻿]/g;

/** SEC-D4: NFC, strip controls/bidi/zero-width, trim, cap at `max` code points (never splits a surrogate pair).
 *  Leading = + - @ are KEPT (IND-10): every new surface renders text with `{text}` interpolation only (no raw-HTML blocks). */
export function sanitizeText(s: unknown, max = 80): string {
  const clean = String(s ?? '').normalize('NFC').replace(UNSAFE_CHARS, '').trim();
  if (clean.length <= max) return clean;
  return Array.from(clean).slice(0, max).join('').trim();
}

export const BOUNDS = {
  valueMax: 1e11, unitsMax: 1e9, isaAmountMax: 1_000_000,
  gbpInr: [50, 250] as readonly [number, number], usdInr: [40, 200] as readonly [number, number],
} as const;

/** SEC-D5: a rate outside the band is treated as unavailable (next source in the chain). Same band for manual entry. */
export function fxSane(pair: 'gbpInr' | 'usdInr', rate: unknown): rate is number {
  const [lo, hi] = BOUNDS[pair];
  return typeof rate === 'number' && Number.isFinite(rate) && rate >= lo && rate <= hi;
}

/** SEC-D3: any untrusted JSON. Drops __proto__, constructor and prototype keys at every depth. */
export function safeJsonParse(text: string): unknown {
  return JSON.parse(text, (k, v) => (k === '__proto__' || k === 'constructor' || k === 'prototype' ? undefined : v));
}
