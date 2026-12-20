import { writable } from 'svelte/store';
import type { AppState, CommitResult, FxMeta, Holding, SheetKind, SheetPayload, SyncStatus, Tab, UndoResult, UndoToken } from './types';
import { approxStorageBytes as approxBytes, createStateCore, syncEnabled as hasSync, type StorageLike } from './storeModel';
import { DEFAULT_GBP_INR, FX_KEY, pickGbpInr, readCache } from './fx';
import { upgrade } from './upgrade';
import { tidyCopy } from './backup';
import { fxSane } from './safety';
import { log } from './log';

const fresh = (): AppState => ({ v: 1, profile: null, checks: {}, items: [] as AppState['items'], cats: null });

/** In-memory fallback when localStorage is unavailable (private mode, blocked storage). */
function memoryStorage(): StorageLike {
  const m = new Map<string, string>();
  return {
    getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: k => { m.delete(k); },
    key: i => [...m.keys()][i] ?? null, get length() { return m.size; },
  };
}
const ls: StorageLike = (() => { try { return localStorage; } catch { return memoryStorage(); } })();
const core = createStateCore<AppState>(ls, fresh);
/** Data last saved by older versions is brought up to date when it is read, as the old app does. */
function upgradeSaved() {
  if (core.broken) return;
  const s = core.state;
  s.items ??= [];
  const tidied = tidyCopy(s, ls);
  if (upgrade(s) || tidied) core.looseWrite(s);
}
/** The saved data can't be read, so the app shows Recovery instead and nothing is written. */
export let broken = false;
try { upgradeSaved(); broken = core.broken; } catch { broken = true; }

/** In memory, never persisted. Bumped by every write (patch, update, tryUpdate, commitUndoable, undo) and every reload. */
export const revision = writable<number>(core.revision);
/** Q6: false -> "Setu isn't saving on this device" banner. */
export const storageOk = writable<boolean>(core.probeStorage());

// Core state store — wraps localStorage
function createAppStore() {
  const { subscribe, set } = writable<AppState>(core.state);
  /** Before every change: use what another tab saved. If that can't be read, start again on the Recovery screen. */
  const latest = () => { core.refresh(); if (core.broken) location.reload(); core.state.items ??= []; return core.state; };
  const sync = () => { set(core.state); revision.set(core.revision); };

  return {
    subscribe,
    // Mutable patch — mutates state in-place (use for simple field sets). Storage errors swallowed (main behaviour).
    patch(fn: (s: AppState) => void) {
      const s = latest();
      fn(s);
      core.looseWrite(s);
      sync();
    },
    // Immutable update — returns new state (use in Spend/Sheet components). Storage errors swallowed (main behaviour).
    update(fn: (s: AppState) => AppState) {
      core.looseWrite(fn(latest()));
      sync();
    },
    /** Picks up what another tab saved. Writes nothing. */
    refresh() { const r = core.revision; latest(); if (core.revision !== r) sync(); },
    reload() {
      core.reload();
      if (core.broken) location.reload();
      upgradeSaved();
      sync();
    },
    /** New flows: memory changes only after storage accepted the write. */
    tryUpdate(fn: (s: AppState) => AppState, quiet = false): CommitResult {
      const r = core.tryUpdate(fn, quiet);
      if (r.ok) sync(); else { storageOk.set(false); log('storage.write_failed', { reason: r.reason }, 'warn'); }
      return r;
    },
    commitUndoable(fn: (s: AppState) => AppState): { ok: true; token: UndoToken } | { ok: false; reason: 'quota' | 'unknown' } {
      const r = core.commitUndoable(fn);
      if (r.ok) sync(); else { storageOk.set(false); log('storage.write_failed', { reason: r.reason }, 'warn'); }
      return r;
    },
    undo(t: UndoToken): UndoResult {
      const r = core.undo(t);
      if (r.ok) sync();
      return r;
    },
  };
}

export const appState = createAppStore();
/** Current holdings, objects only (sheets read this at open and again before a commit). */
export const currentHoldings = (): Holding[] =>
  (Array.isArray(core.state.holdings) ? core.state.holdings : []).filter((h): h is Holding => !!h && typeof h === 'object');
export const tryUpdate = appState.tryUpdate;
export const commitUndoable = appState.commitUndoable;
export const undo = appState.undo;

/** Q10: legacy Supabase sync is on (detected by key enumeration; the value is never read). */
export const syncEnabled = (): boolean => hasSync(ls);
/** Whether an account is signed in here, and how syncing is going (sync/engine.ts keeps both up to date). */
export const syncOn = writable(syncEnabled());
export const syncStatus = writable<SyncStatus>({ st: 'off', text: '' });
/** Q6: approximate bytes used; copy must say "about". */
export const approxStorageBytes = (): number => approxBytes(ls);

// FX: cache chain at start-up (today's cache -> last cache with its date, ours or the old app's -> 129 default), SEC-D5 band.
const todayIso = () => new Date().toISOString().slice(0, 10);
function savedFx() {
  const mine = readCache(ls, FX_KEY), old = core.state.fxRate;
  const theirs = old && fxSane('gbpInr', old.rate) ? { rate: old.rate as number, at: String(old.at ?? '').slice(0, 10) } : null;
  return theirs && (!mine || theirs.at > mine.at) ? theirs : mine;
}
const startFx = pickGbpInr(savedFx(), todayIso());
export const fxMeta = writable<FxMeta>(startFx);
export const fxRate = writable<number>(startFx.rate || DEFAULT_GBP_INR);

let fxAt = 0;
/** On opening, and on coming back after 10 minutes: an app left open kept an old rate, so two devices showed different balances. */
export async function refreshFx(): Promise<void> {
  if (document.hidden || Date.now() - fxAt < 6e5) return;
  try {
    const r = await fetch('https://api.frankfurter.dev/v1/latest?base=GBP&symbols=INR');
    if (!r.ok) return;
    const j = await r.json() as { rates: { INR: number }; date?: string };
    const rate = j.rates.INR;
    if (fxSane('gbpInr', rate)) {
      fxAt = Date.now();
      const at = todayIso(), date = typeof j.date === 'string' ? j.date : at;
      fxRate.set(rate);
      fxMeta.set({ rate, at: date, source: 'live' });
      try { ls.setItem(FX_KEY, JSON.stringify({ rate, at, date })); } catch { /* quota */ }
      log('fx.refresh', { ok: true });
    }
  } catch {
    log('fx.refresh', { ok: false });
  }
}

// The form open over the page (App.svelte shows it)
export const sheet = writable<{ kind: SheetKind; title: string; payload: SheetPayload } | null>(null);
export const openSheet = (kind: SheetKind, title: string, payload: SheetPayload = {}) => sheet.set({ kind, title, payload });

/** Amounts hidden on every tab except Spending. Kept on this device only, never synced. */
export const HIDE_KEY = 'setu-hide';
const readHide = () => { try { return ls.getItem(HIDE_KEY) === '1'; } catch { return false; } };
export const hideMoney = writable(readHide());
export const followHide = () => hideMoney.set(readHide());
export const toggleHide = () => hideMoney.update(v => { try { if (v) ls.removeItem(HIDE_KEY); else ls.setItem(HIDE_KEY, '1'); } catch { /* until the app is closed */ } return !v; });

// Active tab
export const activeTab = writable<Tab>('home');

// View month (null = current)
export const viewMonth = writable<string | null>(null);

export function dismissNudge(id: string) {
  appState.patch(s => {
    s.dismissedNudges = [...(s.dismissedNudges ?? []), id];
  });
}
