// Europe/London calendar helpers (architecture §7.1). Pure: callers pass `now`.
import type { TaxYear } from '../types.ts';

const LONDON = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' });

/** YYYY-MM-DD in Europe/London, whatever the device zone (the owner travels to India). */
export function londonToday(now: Date): string {
  const p: Record<string, string> = {};
  for (const x of LONDON.formatToParts(now)) p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day}`;
}

/** UK tax year containing `isoDate`: 6 April to 5 April. */
export function taxYearOf(isoDate: string): TaxYear {
  const y = +isoDate.slice(0, 4), s = isoDate >= `${y}-04-06` ? y : y - 1;
  return { label: `${s}-${String((s + 1) % 100).padStart(2, '0')}`, start: `${s}-04-06`, end: `${s + 1}-04-05` };
}
