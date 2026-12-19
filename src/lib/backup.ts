import { readState } from './storeModel.ts';
import { safeJsonParse } from './safety.ts';
import type { AppState } from './types.ts';

// Same format as the legacy app: the whole setu-v1 state as JSON.
const STORAGE_KEY = 'setu-v1';
const BEFORE_KEY = 'setu-v1-before-restore';
export const AT_KEY = BEFORE_KEY + '-at';
const KEEP_MS = 7 * 864e5;
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export const RESTORED_FLAG = 'setu-restored';

const isObj = (x: unknown) => !!x && typeof x === 'object' && !Array.isArray(x);
const listOk = (x: unknown) => x == null || (Array.isArray(x) && x.every(isObj));

/** Parse backup text (file or pasted). Throws if it isn't a Setu backup, or is too damaged to open. */
export function parseBackup(text: string): AppState {
  const o = safeJsonParse(text.replace(/^\uFEFF/, '').trim()) as AppState, p = o?.profile;
  if (o?.v !== 1 || !isObj(p) || ![o.items, o.holdings, o.credits, o.recur, o.cats, p!.ukItems, p!.indiaItems, p!.ukDebts].every(listOk)
    || !Array.isArray(o.dismissedNudges ?? []) || !(o.items ?? []).every(x => /^\d{4}-\d\d-\d\d$/.test(x.date))) throw new Error('not a Setu backup');
  return o;
}

/** True when the device already holds data worth warning about before replacing. */
export function hasData(s: AppState): boolean {
  return !!(s.profile || s.items?.length || s.holdings?.length);
}

/** Summary of what a backup contains, for the confirmation step. */
export function describe(s: AppState): string {
  const n = s.items?.length ?? 0, h = s.holdings?.length ?? 0;
  const what = `${n} spending entr${n === 1 ? 'y' : 'ies'} and ${h} investment${h === 1 ? '' : 's'}`;
  return s.profile?.name ? `${s.profile.name}’s data: ${what}` : `It has ${what}`;
}

const dropCopy = (ls: Store) => { ls.removeItem(BEFORE_KEY); ls.removeItem(AT_KEY); };

/**
 * Replace this device's data with the backup, then reload so every view reads it. The data it replaces is kept for
 * 7 days so a mistaken restore can be undone. False if there's no room: nothing has changed then.
 * `recovering`: the app couldn't open the current data, so it never replaces a copy kept earlier.
 */
export function restore(next: AppState, store?: Store, recovering = false): boolean {
  let ls: Store;
  try { ls = store ?? localStorage; } catch { return false; }   // the browser blocks storage
  const cur = ls.getItem(STORAGE_KEY), old = cur && readState<AppState>(cur), at = Date.now();
  const had = [ls.getItem(BEFORE_KEY), ls.getItem(AT_KEY)];
  try {
    if (old && hasData(old) && !(recovering && had[0])) ls.setItem(BEFORE_KEY, cur);   // unreadable data never replaces a good copy
    delete next.restoredAt;
    if (ls.getItem(BEFORE_KEY)) { ls.setItem(AT_KEY, String(at)); next.restoredAt = at; }
    ls.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    dropCopy(ls);
    try { if (had[0]) ls.setItem(BEFORE_KEY, had[0]); if (had[1]) ls.setItem(AT_KEY, had[1]); } catch {}
    return false;
  }
  return true;
}

/** At start-up: delete the copy after 7 days, or when the data it belongs to is gone ("Start over" in the old app
 *  leaves it behind). Copies from before this rule get 7 days from now. True if the state changed. */
export function tidyCopy(s: AppState, ls: Store, now = Date.now()): boolean {
  try {
    if (!ls.getItem(BEFORE_KEY)) return false;
    const at = Number(ls.getItem(AT_KEY));
    if (hasData(s) && !at) { ls.setItem(AT_KEY, String(now)); s.restoredAt = now; return true; }
    if (!hasData(s) || s.restoredAt !== at || now - at > KEEP_MS) dropCopy(ls);
  } catch { /* storage blocked */ }
  return false;
}

/** Whether a restore can be undone. */
export function canUndoRestore(ls?: Store): boolean {
  try { return !!readState((ls ?? localStorage).getItem(BEFORE_KEY) ?? ''); } catch { return false; }
}
export function undoRestore(ls: Store = localStorage): void {
  const raw = ls.getItem(BEFORE_KEY);
  if (!raw) return;
  // Data kept from before signing in (engine.ts, finish) was never part of the online copy. Going back to it signs out too, or it would replace that copy.
  if (ls.getItem('setu-sync-took') === ls.getItem(AT_KEY)) for (const k of ['', '-base', '-took']) ls.removeItem('setu-sync' + k);
  dropCopy(ls);                    // frees the room first; put back if the write fails
  try { ls.setItem(STORAGE_KEY, raw); } catch { ls.setItem(BEFORE_KEY, raw); }
}

/** For the Recovery screen: the stored text as it is. */
export const savedText = (): string => { try { return localStorage.getItem(STORAGE_KEY) ?? ''; } catch { return ''; } };
/** Deletes every copy on this device and signs out of the old app's sync: its leftovers on an empty device could
 *  otherwise empty the online copy. Does nothing if the data isn't the text the person was told about. */
export function deleteAll(told: string): void {
  if (savedText() === told) for (const k of Object.keys(localStorage)) if (/^setu-(v1|sync)/.test(k)) localStorage.removeItem(k);
  location.reload();
}

/** Hand the user a file. Returns false if downloads aren't available. */
export function saveFile(name: string, text: string, type: string): boolean {
  try {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

/** Download the state as setu-backup-YYYY-MM-DD.json. Returns false if downloads aren't available. */
export const download = (s: AppState): boolean =>
  saveFile(`setu-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(s), 'application/json');
