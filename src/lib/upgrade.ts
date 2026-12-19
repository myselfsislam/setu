import { isoDay, monthKey, shiftKey } from './daily.ts';
import type { AppState } from './types.ts';

/** Brings data last saved by older versions up to date, as the old app does when it opens. True if anything changed. */
export function upgrade(s: AppState): boolean {
  let changed = false;
  const p = s.profile;
  // Repeating spending became bills. If this month's was already logged as spending, the bill starts next month.
  if (p && s.recur?.length) {
    const cur = monthKey(s, isoDay(new Date()));
    p.ukItems = Array.isArray(p.ukItems) ? p.ukItems : +(p.bills || 0) > 0 ? [{ id: 'bills', name: 'Bills', amt: +p.bills!, day: 1, every: 1, from: '' }] : [];
    for (const r of s.recur) {
      if (!(+r.amt > 0) || p.ukItems.some(x => x.id === 'rec-' + r.id)) continue;
      const logged = s.items.some(x => x.rid === r.id && monthKey(s, x.date) === cur);
      p.ukItems.push({ id: 'rec-' + r.id, name: (r.name || 'Regular payment').slice(0, 40), amt: +r.amt, day: Math.min(31, Math.max(1, +(r.day || 1))), every: 1, from: logged ? shiftKey(cur, 1) : '' });
    }
    s.recur = []; changed = true;
  }
  // India bills were marked paid under other names for a while. The old app's mark wins if there are both.
  for (const month of Object.values(s.pay ?? {})) {
    for (const k of Object.keys(month ?? {})) {
      const m = /^(?:in|inv):(.+)$/.exec(k);
      if (!m) continue;
      month['item:' + m[1]] ??= month[k]; delete month[k]; changed = true;
    }
  }
  return changed;
}
