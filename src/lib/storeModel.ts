// State core behind store.ts (architecture §6.4). Storage is injected so node --test can run it.
// Rules: memory changes only after storage accepted a STRICT write (tryUpdate / commitUndoable / undo), so a failure
// leaves both untouched. LOOSE writes (existing patch/update flows) keep main's behaviour: errors are swallowed.
import type { CommitResult, Holding, UndoResult, UndoToken } from './types.ts';

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
  key(i: number): string | null;
  readonly length: number;
}
export interface StateLike { v: 1; holdings?: Holding[]; items?: unknown; profile?: unknown }

export const STORAGE_KEY = 'setu-v1';
const SYNC_KEY = 'setu-sync';

const isQuota = (e: unknown) => e instanceof Error
  && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || (e as { code?: number }).code === 22);

/** Saved text as a state, or null if this version can't use it. */
export function readState<S extends StateLike>(raw: string): S | null {
  try {
    const s = JSON.parse(raw) as S | null;
    return s && s.v === 1 && Array.isArray(s.items ?? []) && typeof (s.profile ?? {}) === 'object' ? s : null;
  } catch { return null; }
}

export function createStateCore<S extends StateLike>(ls: StorageLike, fresh: () => S) {
  let seen: string | null = null;  // the stored text this tab last read or wrote
  let broken = false;              // there is stored text we can't read: never write over it
  const stored = () => { try { return ls.getItem(STORAGE_KEY); } catch { return seen; } };
  const load = (): S => {
    seen = stored();
    const s = seen && seen !== 'null' ? readState<S>(seen) : fresh();
    broken = !s;
    return s ?? fresh();
  };
  let state = load(), rev = 0;
  const write = (next: S) => { const t = JSON.stringify(next); ls.setItem(STORAGE_KEY, t); seen = t; };
  /** Picks up what another tab saved, so a change is never applied to old data and saved over it. */
  const refresh = () => { if (stored() !== seen) { state = load(); rev++; } };
  const strict = (fn: (s: S) => S, quiet = false): CommitResult => {
    if (broken) return { ok: false, reason: 'unknown' };
    const next = fn(state);
    try { write(next); }
    catch (e) { return { ok: false, reason: isQuota(e) ? 'quota' : 'unknown' }; }
    state = next;
    return { ok: true, rev: quiet ? rev : ++rev };
  };
  return {
    get state(): S { return state; },
    get broken(): boolean { return broken; },
    refresh,
    /** In memory, never persisted. Bumped by every reload and every write, except new prices. */
    get revision(): number { return rev; },
    /** main's persist(): swallow storage errors, memory moves regardless. Existing flows only. */
    looseWrite(next: S): void {
      if (broken) return;
      try { write(next); } catch { /* main behaviour */ }
      state = next;
      rev++;
    },
    /** `quiet`: prices arriving by themselves. Not something the person did, so an Undo on screen still works. */
    tryUpdate(fn: (s: S) => S, quiet = false): CommitResult { refresh(); return strict(fn, quiet); },
    /** Import, ISA delete and Remove INDmoney: Undo token = pre-commit holdings (by reference) + revision after commit. */
    commitUndoable(fn: (s: S) => S): { ok: true; token: UndoToken } | { ok: false; reason: 'quota' | 'unknown' } {
      refresh();
      const before = state.holdings, r = strict(fn);
      return r.ok ? { ok: true, token: { rev: r.rev, holdings: before } } : r;
    },
    /** Restores the token's holdings only if nothing else wrote or reloaded since. Other keys untouched. */
    undo(t: UndoToken): UndoResult {
      refresh();
      if (rev !== t.rev) return { ok: false, reason: 'changed' };
      const next = { ...state };
      if (t.holdings === undefined) delete next.holdings; else next.holdings = t.holdings as Holding[];
      const r = strict(() => next);
      return r.ok ? { ok: true } : r;
    },
    /** storage event from another tab (REG-11). */
    reload(): void { state = load(); rev++; },
    /** Q6: re-write setu-v1 with its own bytes. Creates no new key. */
    probeStorage(): boolean {
      try {
        const cur = ls.getItem(STORAGE_KEY);
        if (cur === null) return true; // nothing stored yet: nothing to probe without creating a key
        ls.setItem(STORAGE_KEY, cur);
        return true;
      } catch { return false; }
    },
  };
}

/** Q10: presence of legacy 'setu-sync' by key() enumeration. NEVER getItem: its value is the sync session. */
export function syncEnabled(ls: Pick<StorageLike, 'key' | 'length'>): boolean {
  for (let i = 0; i < ls.length; i++) if (ls.key(i) === SYNC_KEY) return true;
  return false;
}

/** Q6: approximate bytes used by this origin's keys (UTF-16 x 2). Skips the sync session value (never read). */
export function approxStorageBytes(ls: StorageLike): number {
  let n = 0;
  for (let i = 0; i < ls.length; i++) {
    const k = ls.key(i);
    if (k === null) continue;
    n += k.length * 2;
    if (k !== SYNC_KEY) n += (ls.getItem(k)?.length ?? 0) * 2;
  }
  return n;
}
