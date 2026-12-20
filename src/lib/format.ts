// ── Hidden amounts ── App.svelte switches this and draws the screen again, so every amount on it goes through here.
let hidden = false;
export const setHidden = (v: boolean): boolean => (hidden = v);
export const DOTS = '••••';
/** Any other figure about someone's money (a %, a number of units): dots while amounts are hidden. */
export const priv = (text: string): string => (hidden ? DOTS : text);

export function gbp(n: number): string {
  if (hidden) return '£' + DOTS;
  const abs = Math.round(Math.abs(n));
  return (n < 0 ? '−' : '') + '£' + abs.toLocaleString('en-GB');
}

export function gbp2(n: number): string {
  if (hidden) return '£' + DOTS;
  return '£' + (n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function inr(n: number): string {
  if (hidden) return '₹' + DOTS;
  const abs = Math.round(Math.abs(n));
  if (abs >= 10_000_000) return (n < 0 ? '−' : '') + '₹' + (abs / 10_000_000).toFixed(1) + 'Cr';
  if (abs >= 100_000)   return (n < 0 ? '−' : '') + '₹' + (abs / 100_000).toFixed(1) + 'L';
  return (n < 0 ? '−' : '') + '₹' + abs.toLocaleString('en-IN');
}

/** Format as compact INR — ₹6.9 L */
export function inrCompact(n: number): string {
  if (hidden) return '₹' + DOTS;
  const abs = Math.abs(n);
  if (abs >= 10_000_000) return (n < 0 ? '−' : '') + '₹' + (abs / 10_000_000).toFixed(1) + ' Cr';
  if (abs >= 100_000)   return (n < 0 ? '−' : '') + '₹' + (abs / 100_000).toFixed(1) + ' L';
  return (n < 0 ? '−' : '') + '₹' + Math.round(abs).toLocaleString('en-IN');
}

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

/** Format a YYYY-MM key as "Dec 2026" */
export function mLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return `${MONTHS[(m - 1) % 12]} ${y}`;
}

/** Format a date string YYYY-MM-DD as "5 Dec" */
export function shortDate(d: string): string {
  const dt = new Date(d + 'T12:00');
  return `${dt.getDate()} ${MONTHS[dt.getMonth()]}`;
}

/** Format YYYY-MM-DD as "5 Apr 2027" (ux-strategy §8: {d Mon yyyy}). String-only: no Date, so no zone shift. */
export function longDate(d: string): string {
  return `${+d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
}

/** Sign glyph used by return lines: + or − (U+2212). */
export const signOf = (n: number): string => (n >= 0 ? '+' : '−');
