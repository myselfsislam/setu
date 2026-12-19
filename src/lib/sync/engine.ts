// LAZY. Accounts and syncing. Start-up code loads this only when someone is signed in, or opens the account form.
import { get } from 'svelte/store';
import { appState, syncOn, syncStatus } from '../store';
import { RESTORED_FLAG, restore } from '../backup';
import { upgrade } from '../upgrade';
import type { AppState, SyncStatus } from '../types';
import * as api from './client';
import { ApiError, BASE, TOOK, type Row, type Session, type Tokens } from './client';
import { asKey, b64u, cleanEmail, keysFrom, legacyKey, newKey, open, packWraps, readWraps, seal, ub64u, unwrapKey, wrapKey, type Keys } from './crypto';
import { isEmpty, mergeAll, pick, same, usable, type Shared } from './merge';

type Bytes = Uint8Array<ArrayBuffer>;
export class Stop extends Error { constructor(public code: 'locked' | 'again' | 'gone' | 'storage' | 'wrong') { super(code); } }

// ── Syncing ──
const readBase = (): Shared | null => { try { return JSON.parse(localStorage.getItem(BASE) ?? 'null'); } catch { return null; } };
const saveBase = (o: Shared) => localStorage.setItem(BASE, JSON.stringify(o));
async function openRow(row: Row, key: Bytes): Promise<Shared> {
  let o: unknown;
  try { o = await open(row.data, key); } catch { throw new Stop('locked'); }
  if (!usable(o)) throw new Stop('locked');
  return pick(o);
}
let applying = false;
/** Combines what's online with the newest local data. Memory and storage change together, or not at all. */
function apply(remote: Shared, base: Shared | null, remoteFirst = false): Shared {
  const f = (s: AppState): AppState => {
    const L = pick(s), M = remoteFirst ? mergeAll(remote, L, base) : mergeAll(L, remote, base);
    if (same(L, M)) return s;
    const n = structuredClone({ ...s, ...M }) as AppState;
    upgrade(n);
    return n;
  };
  if (f(get(appState)) !== get(appState)) {
    applying = true;
    try { if (!appState.tryUpdate(f).ok) throw new Stop('storage'); } finally { applying = false; }
  }
  return pick(get(appState));
}

async function once(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    let ss = api.getSession();
    if (!ss?.uid) return;
    if (!ss.key || !ss.refresh) throw new Stop('again');
    ss = await api.fresh(ss);
    const key = ub64u(ss.key!), row = await api.getRow(ss);
    if (!row && ss.last) throw new Stop('gone');
    const remote = row && await openRow(row, key).catch(e => { if (row.salt !== ss!.salt) throw new Stop('again'); throw e; });
    const now = api.getSession();
    if (now?.uid !== ss.uid || now.key !== ss.key) return;   // signed out, or changed, while waiting
    const mine = remote ? apply(remote, readBase()) : pick(get(appState));
    let salt = row?.salt ?? ss.salt!;
    if (!remote || !same(mine, remote)) {
      const saved = await api.putRow(ss, row, salt, await seal(mine, key));
      if (!saved) continue;
      salt = saved.salt;
    }
    const s2 = api.getSession();
    if (s2?.uid !== ss.uid || s2.key !== ss.key) return;
    saveBase(mine); api.setSession({ ...s2, salt, last: Date.now() });
    return;
  }
  throw new Error('busy');
}
let running: Promise<void> | null = null, again = false;
export async function syncNow(): Promise<void> {
  if (running) { again = true; return running; }
  if (!api.getSession()) return;
  report('busy');
  running = (async () => {
    try { do { again = false; await api.oneAtATime(once); } while (again); report(); }
    catch (e) {
      const code = e instanceof Stop ? e.code : e instanceof ApiError && [400, 401, 403].includes(e.status) ? 'again' : navigator.onLine ? 'retry' : 'offline';
      report(code);
    } finally { running = null; }
  })();
  return running;
}
function report(st: SyncStatus['st'] | undefined = undefined): void {
  const s = api.getSession(), last = s?.last;
  syncOn.set(!!s); st ??= s ? 'ok' : 'off';
  const m = last ? Math.round((Date.now() - last) / 6e4) : -1;
  const text = st === 'off' ? '' : st === 'busy' ? 'Syncing…' : st === 'again' || st === 'locked' ? 'Not syncing. Please sign in again.' : st === 'gone' ? 'Not syncing. The online copy was deleted.'
    : st === 'storage' ? 'Not syncing. This device is full.' : st === 'offline' ? 'Offline. Syncs when you’re back.' : st === 'retry' ? 'Couldn’t sync. Trying again soon.'
    : m < 0 ? '' : m < 1 ? 'Synced just now' : m < 60 ? `Synced ${m} min ago` : `Synced ${Math.round(m / 60)} h ago`;
  syncStatus.set({ st, text });
}

let started = false, timer: ReturnType<typeof setTimeout> | undefined;
const soon = () => { clearTimeout(timer); timer = setTimeout(syncNow, 2500); };
export function start(): void {
  const s = api.getSession();
  syncOn.set(!!s);
  if (!s) return;
  void syncNow();
  if (started) return;
  started = true;
  let first = true;
  appState.subscribe(() => { if (first) first = false; else if (!applying && api.getSession()) soon(); });
  const visible = () => document.visibilityState === 'visible';
  document.addEventListener('visibilitychange', () => { clearTimeout(timer); void syncNow(); });   // also when leaving, so a last change isn't left behind
  addEventListener('online', () => void syncNow());
  addEventListener('storage', e => { if (e.key === 'setu-sync') report(); });
  setInterval(() => { if (visible()) void syncNow(); }, 60_000);
}

// ── Accounts ──
/** Signed in but not finished: kept in memory until the person has chosen what to do with two sets of data. */
export interface Ready { ss: Session; row: Row | null; key: Bytes; remote: Shared | null }
export interface Locked { ss: Session; row: Row; keys: Keys }
export type SignedIn = { ready: Ready } | { locked: Locked };

async function enter(j: Tokens, email: string, keys: Keys): Promise<SignedIn> {
  const ss: Session = { ...api.sessionFrom(j, email), v: 2 }, row = await api.getRow(ss);
  if (!row) return { ready: await create(ss, null, newKey(), keys, null) };
  const w = readWraps(row.salt), got = w && await unwrapKey(w, keys.wrap);
  if (!got) return { locked: { ss, row, keys } };
  const remote = await openRow(row, got.key);
  // A change of password that stopped half way leaves two ways in. The one that just worked is the right one.
  if (w.length > 1) { const salt = packWraps([got.wrap]), r = await api.putRow(ss, row, salt, row.data).catch(() => null); if (r) return { ready: { ss, row: r, key: got.key, remote } }; }
  return { ready: { ss, row, key: got.key, remote } };
}
/** Locks data with a new key that only `keys` opens, then saves it in place of what was there. */
async function create(ss: Session, row: Row | null, key: Bytes, keys: Keys, remote: Shared | null): Promise<Ready> {
  const salt = packWraps([await wrapKey(key, keys.wrap)]);
  if (!row) return { ss: { ...ss, salt }, row: null, key, remote };
  const r = await api.putRow(ss, row, salt, await seal(remote ?? {}, key));
  if (!r) throw new Error('busy');
  return { ss, row: r, key, remote };
}
export async function signIn(email: string, password: string): Promise<SignedIn> {
  const keys = await keysFrom(email, password);
  return enter(await api.passwordToken(cleanEmail(email), keys.auth), email, keys);
}
/** null: an email was sent, to confirm the address. */
export async function signUp(email: string, password: string): Promise<SignedIn | null> {
  const keys = await keysFrom(email, password), j = await api.signup(cleanEmail(email), keys.auth);
  return j?.access_token ? enter(j, email, keys) : null;
}
export const forgot = (email: string) => api.recover(cleanEmail(email));

/**
 * Changes the password. The data is locked with a new key first, which BOTH passwords open, so stopping at any point leaves a
 * way in. Only when the server has the new password is the old way in removed.
 */
async function rekey(ss: Session, row: Row, remote: Shared, keys: Keys, old: { by: CryptoKey; s?: string }): Promise<Ready> {
  const key = newKey(), mine = await wrapKey(key, keys.wrap);
  const both = await api.putRow(ss, row, packWraps([mine, await wrapKey(key, old.by, old.s)]), await seal(remote, key));
  if (!both) throw new Error('busy');
  await api.setSecret(ss, keys.auth);
  const only = await api.putRow(ss, both, packWraps([mine]), both.data).catch(() => null);
  return { ss: { ...ss, v: 2 }, row: only ?? both, key, remote };
}
/** Moves an account made in the old app: signs in with its old password one last time, then sets one that is never sent. */
export async function moveOver(email: string, oldPassword: string, password: string, passphrase = ''): Promise<Ready> {
  const j = await api.passwordToken(cleanEmail(email), oldPassword), ss = api.sessionFrom(j, email), row = await api.getRow(ss), keys = await keysFrom(email, password);
  if (!row) { await api.setSecret(ss, keys.auth); return create({ ...ss, v: 2 }, null, newKey(), keys, null); }
  const w = readWraps(row.salt);
  for (const pw of [oldPassword, passphrase].filter(Boolean)) {
    for (const s of w ? w.flatMap(x => x.s ?? []) : [row.salt]) {
      try {
        const k = await legacyKey(pw, s), by = await asKey(k), got = w ? await unwrapKey(w, by) : { key: k };
        if (got) return await rekey(ss, row, await openRow(row, got.key), keys, { by, s });
      } catch (e) { if (!(e instanceof Stop)) throw e; }
    }
  }
  throw new Stop('locked');
}
/** The same for a device that's still signed in: its saved key opens the data, so the old password isn't needed. */
export async function moveOverHere(password: string): Promise<void> {
  await syncNow();
  await api.oneAtATime(async () => {
    const ss = await api.fresh(saved()), row = await api.getRow(ss), keys = await keysFrom(ss.email, password);
    if (!row) throw new Stop('gone');
    const k = ub64u(ss.key!);
    keep(await rekey(ss, row, await openRow(row, k), keys, { by: await asKey(k), s: ss.salt }));
  });
  await syncNow();
}
export async function changePassword(current: string, password: string): Promise<void> {
  await syncNow();
  await api.oneAtATime(async () => {
    const ss = await api.fresh(saved()), row = await api.getRow(ss), was = await keysFrom(ss.email, current);
    if (!row) throw new Stop('gone');
    const got = await unwrapKey(readWraps(row.salt) ?? [], was.wrap);
    if (!got) throw new Stop('wrong');
    keep(await rekey(ss, row, await openRow(row, got.key), await keysFrom(ss.email, password), { by: was.wrap }));
  });
  await syncNow();
}
function saved(): Session { const s = api.getSession(); if (!s?.key) throw new Stop('again'); return s; }
const keep = (r: Ready) => api.setSession({ ...r.ss, key: b64u(r.key), salt: r.row?.salt ?? r.ss.salt, v: 2, last: r.row ? Date.now() : undefined });

/** From the link in a "forgot password" email. */
export async function resetPassword(j: Tokens, password: string): Promise<SignedIn> {
  const u = await api.whoami(j.access_token), keys = await keysFrom(u.email, password), here = api.getSession();
  const ss: Session = { ...api.sessionFrom({ ...j, user: u }, u.email), v: 2 };
  await api.setSecret(ss, keys.auth);
  const row = await api.getRow(ss);
  if (!row) return { ready: await create(ss, null, newKey(), keys, null) };
  if (here?.uid === u.id && here.key) {   // this device can still open the online copy
    const remote = await openRow(row, ub64u(here.key)).catch(() => null);
    if (remote) return { ready: await create(ss, row, newKey(), keys, remote) };
  }
  return { locked: { ss, row, keys } };
}
export const linkEmail = async (j: Tokens) => (await api.whoami(j.access_token)).email;
/** An online copy the new password doesn't open: try an earlier one, or the passphrase from the first version of sync. */
export async function unlock(l: Locked, earlier: string): Promise<Ready> {
  const w = readWraps(l.row.salt), tries: (() => Promise<Bytes | null>)[] = w
    ? [async () => (await unwrapKey(w, (await keysFrom(l.ss.email, earlier)).wrap))?.key ?? null, ...w.flatMap(x => (x.s ? [async () => (await unwrapKey(w, await asKey(await legacyKey(earlier, x.s!))))?.key ?? null] : []))]
    : [() => legacyKey(earlier, l.row.salt)];
  for (const t of tries) {
    const k = await t(), remote = k && await openRow(l.row, k).catch(() => null);
    if (remote) return create(l.ss, l.row, newKey(), l.keys, remote);
  }
  throw new Stop('wrong');
}
/** Gives up on an online copy that can't be opened: this device's data replaces it. */
export const replaceLocked = async (l: Locked): Promise<Ready> => ({ ...await create(l.ss, l.row, newKey(), l.keys, pick(get(appState))) });

export type Choice = 'online' | 'both' | 'device';
/** Both this device and the account hold different data, so the person has to say what happens. */
export function mustChoose(r: Ready): boolean {
  const L = pick(get(appState)), here = api.getSession();
  if (!r.remote || isEmpty(r.remote) || isEmpty(L) || same(L, r.remote)) return false;
  return !(here?.uid === r.ss.uid && readBase());   // signing in again on a device that was in sync: the usual merge is right
}
/** Saves the sign-in and starts syncing. True if the page is about to reload. */
export async function finish(r: Ready, choice?: Choice): Promise<boolean> {
  const here = api.getSession(), L = pick(get(appState)), resume = here?.uid === r.ss.uid && !!readBase();
  if (!resume) {
    if (r.remote) saveBase(r.remote);
    if (!r.remote || isEmpty(r.remote)) localStorage.removeItem(BASE);
    else if (isEmpty(L) || choice === 'both') apply(r.remote, null, true);
    else if (choice === 'online') {
      const s = get(appState), own = Object.fromEntries(Object.entries(s).filter(([k]) => !(k in L) || (k === 'split' && !r.remote!.split)));
      const next = { v: 1, profile: null, checks: {}, items: [], cats: null, ...own, ...r.remote } as unknown as AppState;
      if (!restore(next)) { localStorage.removeItem(BASE); throw new Stop('storage'); }
      keep(r); localStorage.setItem(TOOK, String(next.restoredAt));   // undoing this also signs out (backup.ts)
      try { sessionStorage.setItem(RESTORED_FLAG, 'Signed in'); } catch { /* only a message */ }
      location.reload();
      return true;
    }
  }
  keep(r);
  start();
  await syncNow();
  return false;
}

export async function signOut(): Promise<void> {
  const s = api.getSession();
  clearTimeout(timer); api.forget(); report();
  if (s?.access) await api.logout(s).catch(() => {});
}
export async function deleteOnline(): Promise<void> {
  await api.oneAtATime(async () => { const s = await api.fresh(saved()); await api.deleteRow(s); });
  await signOut();
}
export const session = api.getSession;
export type { Tokens };
