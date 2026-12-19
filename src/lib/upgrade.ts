import { isoDay, monthKey, shiftKey } from './daily.ts';
import { newHoldingId as newId } from './wealth/holdings.ts';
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
  // Investments: set-ups from before the list had two totals. The old app makes them a list, and repairs missing parts.
  const old = p as { invested?: number; savedUK?: number } | null;
  if (!Array.isArray(s.holdings)) {
    const start = [s.startDate || isoDay(new Date()), ...s.items.map(x => x.date).filter(Boolean)].sort()[0];
    const L = ([['Mutual funds and shares', 'in', 'mf', old?.invested], ['UK savings', 'uk', 'savings', old?.savedUK]] as const).filter(x => +(x[3] || 0) > 0);
    if (L.length) { s.holdings = L.map(([name, cty, type, v]) => ({ id: newId(), name, cty, type, value: +v!, paid: +v!, hist: [[start, +v!]] })); changed = true; }
  } else for (const h of s.holdings) {
    if (!h || typeof h !== 'object') continue;
    if (!h.id) { h.id = newId(); changed = true; }
    if (h.cty !== 'in' && h.cty !== 'uk') { (h as { cty: string }).cty = 'uk'; changed = true; }
  }
  return changed;
}
