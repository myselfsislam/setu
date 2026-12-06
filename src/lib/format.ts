export function gbp(n: number): string {
  const abs = Math.round(Math.abs(n));
  return (n < 0 ? '−' : '') + '£' + abs.toLocaleString('en-GB');
}

export function gbp2(n: number): string {
  return '£' + (n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function inr(n: number): string {
  const abs = Math.round(Math.abs(n));
  if (abs >= 10_000_000) return (n < 0 ? '−' : '') + '₹' + (abs / 10_000_000).toFixed(1) + 'Cr';
  if (abs >= 100_000)   return (n < 0 ? '−' : '') + '₹' + (abs / 100_000).toFixed(1) + 'L';
  return (n < 0 ? '−' : '') + '₹' + abs.toLocaleString('en-IN');
}

/** Format as compact INR — ₹6.9 L */
export function inrCompact(n: number): string {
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
