// Calendar reminders (.ics). Setu has no server, so it can't push notifications; the user's own calendar does it.
// Amounts are deliberately left out: calendars often sync to an online account.
import { billsFor, commitments, isoDay, monthKey, needsMonth, payDay, shiftKey } from './daily.ts';
import type { AppState } from './types.ts';

export interface ReminderOptions { bills: boolean; payday: boolean; daily: string | null; lead: 0 | 1 | 3 }

const esc = (s: string) => s.replace(/[\r\n]+/g, ' ').replace(/[\\;,]/g, c => '\\' + c);
/** RFC 5545: lines over 75 octets continue on the next line after a space. Never splits a character. */
function fold(line: string): string {
  const enc = new TextEncoder();
  let out = '', n = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (n + b > 74) { out += '\r\n '; n = 1; }
    out += ch; n += b;
  }
  return out;
}
const compact = (d: string) => d.replace(/-/g, '');
// All-day events start at midnight, so these land at 9am on the day, the day before, or three days before.
const TRIGGER = { 0: 'PT9H', 1: '-PT15H', 3: '-P2DT15H' } as const;

/** First date on or after `from` with this day of the month. Days 29–31 use the 28th, so short months aren't missed. */
function firstOn(from: string, day: number, every: number): string {
  const dd = String(Math.min(day, 28)).padStart(2, '0');
  let key = from.slice(0, 7);
  while (`${key}-${dd}` < from) key = shiftKey(key, every);
  return `${key}-${dd}`;
}

export interface Reminder { id: string; title: string; note: string; start: string; every: number; day: number }

/** One entry per regular payment, starting at the next one that isn't paid yet. */
export function billReminders(s: AppState, today: string): Reminder[] {
  if (!s.profile) return [];
  const cur = monthKey(s, today), months = Array.from({ length: 25 }, (_, i) => billsFor(s, shiftKey(cur, i), 1, today));
  return commitments(s.profile).filter(c => !needsMonth(c)).flatMap(c => {
    const next = months.map(m => m.find(b => b.key === c.key)).find(b => b && !b.paid && b.due >= today);
    if (!next) return [];
    const dd = `${next.due.slice(0, 8)}${String(Math.min(c.day, 28)).padStart(2, '0')}`;
    return [{ id: c.key, title: `${c.name} due`, every: c.every, day: c.day, start: dd < today ? firstOn(shiftKey(dd.slice(0, 7), c.every) + '-01', c.day, c.every) : dd,
      note: c.day > 28 ? `Taken on day ${c.day}, or the last day of shorter months.` : 'Tick it off in Setu once it has been paid.' }];
  });
}

export function buildIcs(s: AppState, o: ReminderOptions, now: Date): string {
  const today = isoDay(now), stamp = now.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Setu//Reminders//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  const ev = (id: string, start: string[], rule: string, title: string, note: string, trigger: string) => L.push(
    'BEGIN:VEVENT', `UID:${id.replace(/[^\w-]/g, '-')}@setu`, 'DTSTAMP:' + stamp, ...start, 'RRULE:' + rule, 'SUMMARY:' + esc(title),
    'DESCRIPTION:' + esc(note), 'TRANSP:TRANSPARENT', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:' + trigger, 'DESCRIPTION:' + esc(title), 'END:VALARM', 'END:VEVENT');
  const monthly = (r: Reminder, lead: ReminderOptions['lead']) =>
    ev(r.id, ['DTSTART;VALUE=DATE:' + compact(r.start)], `FREQ=MONTHLY;INTERVAL=${r.every};BYMONTHDAY=${Math.min(r.day, 28)}`, r.title, r.note, TRIGGER[lead]);

  if (o.bills) for (const r of billReminders(s, today)) monthly(r, o.lead);
  if (o.payday) {
    const day = payDay(s);
    monthly({ id: 'payday', title: 'Pay day: check Setu', note: 'See your balance and what is still to pay this month.', every: 1, day, start: firstOn(today, day, 1) }, 0);
  }
  if (o.daily) ev('daily-log', [`DTSTART:${compact(today)}T${o.daily.replace(':', '')}00`, 'DURATION:PT5M'], 'FREQ=DAILY', 'Log today’s spending in Setu', 'It takes under a minute.', 'PT0M');
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}
