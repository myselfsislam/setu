// LAZY. Accounts and syncing. Start-up code loads this only when someone is signed in, or opens the account form.
import { get } from 'svelte/store';
import { appState, syncOn, syncStatus } from '../store';
import { AT_KEY, RESTORED_FLAG, restore } from '../backup';
import { upgrade } from '../upgrade';
import type { AppState, SyncStatus } from '../types';
import * as api from './client';
import { ApiError, BASE, TOOK, type Row, type Session, type Tokens } from './client';
import { asKey, b64u, cleanEmail, copyId, keysFrom, legacyKey, newId, newKey, open, packWraps, readWraps, seal, ub64u, unwrapKey, wrapKey, type Keys } from './crypto';
import { isEmpty, mergeAll, pick, same, usable, type Shared } from './merge';

type Bytes = Uint8Array<ArrayBuffer>;
export class Stop extends Error { constructor(public code: 'locked' | 'again' | 'gone' | 'storage' | 'wrong' | 'moved' | 'reused') { super(code); } }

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
function latest(): Shared { applying = true; try { appState.refresh(); } finally { applying = false; } return pick(get(appState)); }
/** Combines what's online with the newest local data. Memory and storage change together, or not at all. */
function apply(remote: Shared, base: Shared | null, remoteFirst = false): Shared {
  latest();   // another tab may have saved and synced just now: merging old memory would look like deletions
  const f = (s: AppState): AppState => {
    const L = pick(s);
    // Nothing set up here is not the same as everything deleted here: the online copy wins.
    const bare = !!remote.profile && !L.profile && (!base || !!base.profile);
    // Nor is an online copy that lost its set-up: an old tab of an earlier version, left at the set-up screen, uploads that.
    const hollow = !!L.profile && !remote.profile && !!base?.profile;
    const M = hollow ? mergeAll(L, remote, null) : bare ? mergeAll(remote, L, null) : remoteFirst ? mergeAll(remote, L, base) : mergeAll(L, remote, base);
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
    const mine = remote ? apply(remote, readBase()) : latest();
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
  if (!got) {   // a reset that stopped half way: this device may still hold the key
    const h = await openHere(ss.uid, row);
    return h ? { ready: await create(ss, row, newKey(), keys, h.remote) } : { locked: { ss, row, keys } };
  }
  const remote = await openRow(row, got.key);
  // A change of password that stopped half way leaves two ways in. The one that just worked is the right one.
  if (w.length > 1) { const salt = packWraps([got.wrap], copyId(row.salt)), r = await api.putRow(ss, row, salt, row.data).catch(() => null); if (r) return { ready: { ss, row: r, key: got.key, remote } }; }
  return { ready: { ss, row, key: got.key, remote } };
}
/** Opens the online copy with the key this device saved when it signed in, if it can. `s`: the old app's salt, if that key is its. */
async function openHere(uid: string, row: Row): Promise<{ key: Bytes; by: CryptoKey; s?: string; remote: Shared } | null> {
  const here = api.getSession();
  if (here?.uid !== uid || !here.key) return null;
  const k = ub64u(here.key), by = await asKey(k), w = readWraps(row.salt), direct = await openRow(row, k).catch(() => null);
  if (direct) return { key: k, by, s: w ? undefined : row.salt, remote: direct };
  const got = w && await unwrapKey(w, by), remote = got && await openRow(row, got.key).catch(() => null);
  return remote ? { key: got.key, by, s: got.wrap.s, remote } : null;
}
/** Locks data with a new key that only `keys` opens, then saves it in place of what was there. */
async function create(ss: Session, row: Row | null, key: Bytes, keys: Keys, remote: Shared | null, id = copyId(row?.salt) || newId()): Promise<Ready> {
  const salt = packWraps([await wrapKey(key, keys.wrap)], id);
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
  const key = newKey(), mine = await wrapKey(key, keys.wrap), id = copyId(row.salt) || newId();
  const both = await api.putRow(ss, row, packWraps([mine, await wrapKey(key, old.by, old.s)], id), await seal(remote, key));
  if (!both) throw new Error('busy');
  await setSecret(ss, keys);
  const only = await api.putRow(ss, both, packWraps([mine], id), both.data).catch(() => null);
  return { ss: { ...ss, v: 2 }, row: only ?? both, key, remote };
}
/** "Different from the old one" means an earlier try got this far and only its answer was lost. */
const setSecret = (ss: Session, keys: Keys) => api.setSecret(ss, keys.auth).catch(e => { if (!/different from the old/i.test(String(e?.message))) throw e; });
/** Moves an account made in the old app: signs in with its old password one last time, then sets one that is never sent. */
export async function moveOver(email: string, oldPassword: string, password: string, passphrase = ''): Promise<Ready> {
  // First as an updated account signs in, so the password of one that has already moved isn't sent as typed.
  const was = await keysFrom(email, oldPassword), t = await api.passwordToken(cleanEmail(email), was.auth).catch(e => { if (/invalid login/i.test(String(e?.message))) return null; throw e; });
  if (t) { void api.logout(api.sessionFrom(t, email)).catch(() => {}); throw new Stop('moved'); }
  const j = await api.passwordToken(cleanEmail(email), oldPassword), ss = api.sessionFrom(j, email), row = await api.getRow(ss), keys = await keysFrom(email, password);
  if (!row) { await setSecret(ss, keys); return create({ ...ss, v: 2 }, null, newKey(), keys, null); }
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
    const h = await openHere(ss.uid, row);
    if (!h) throw new Stop('again');
    if (h.s && b64u(await legacyKey(password, h.s)) === ss.key) throw new Stop('reused');   // the server has seen this one
    keep(await rekey(ss, row, h.remote, keys, h));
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
  const u = await api.whoami(j.access_token), keys = await keysFrom(u.email, password);
  const ss: Session = { ...api.sessionFrom({ ...j, user: u }, u.email), v: 2 };
  const row = await api.getRow(ss), h = row && await openHere(u.id, row), w = row && readWraps(row.salt);
  if (row && h && !w) return { ready: await rekey(ss, row, h.remote, keys, h) };
  // This device can open the online copy, so the new password is added as a way in before it takes effect.
  let now = row;
  if (row && h && w && !await unwrapKey(w, keys.wrap)) now = await api.putRow(ss, row, packWraps([...w, await wrapKey(h.key, keys.wrap)], copyId(row.salt) || newId()), row.data);
  if (row && !now) throw new Error('busy');
  await setSecret(ss, keys);
  if (!now) return { ready: await create(ss, null, newKey(), keys, null) };
  if (!h) {   // the password chosen may be the one the online copy already has
    const got = w && await unwrapKey(w, keys.wrap), remote = got && await openRow(now, got.key).catch(() => null);
    return remote ? { ready: { ss, row: now, key: got.key, remote } } : { locked: { ss, row: now, keys } };
  }
  return { ready: await create(ss, now, newKey(), keys, h.remote).catch(() => ({ ss, row: now, key: h.key, remote: h.remote })) };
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
export const replaceLocked = async (l: Locked): Promise<Ready> => ({ ...await create(l.ss, l.row, newKey(), l.keys, pick(get(appState)), newId()) });

export type Choice = 'online' | 'both' | 'device';
/** Signing in again on a device that was in sync with this same online copy, so the usual merge is right. With another copy
 *  (the old one was deleted or replaced), everything it lacks would look deleted. */
function resumes(r: Ready): boolean {
  const here = api.getSession(), id = copyId(here?.salt);
  return here?.uid === r.ss.uid && !!id && id === copyId(r.row?.salt) && !!readBase();
}
/** Both this device and the account hold different data, so the person has to say what happens. */
export function mustChoose(r: Ready): boolean {
  const L = latest();
  if (!r.remote || isEmpty(r.remote) || isEmpty(L) || same(L, r.remote)) return false;
  return !resumes(r);
}
/** Marks the copy that "Undo restore" would bring back, if any, as from before this sign-in: going back to it signs out (backup.ts). */
const took = () => { const at = localStorage.getItem(AT_KEY); if (at) localStorage.setItem(TOOK, at); else localStorage.removeItem(TOOK); };
/** Saves the sign-in and starts syncing. True if the page is about to reload. */
export async function finish(r: Ready, choice?: Choice): Promise<boolean> {
  const L = latest();
  if (!resumes(r)) {
    if (r.remote) saveBase(r.remote);
    if (!r.remote || isEmpty(r.remote)) localStorage.removeItem(BASE);
    else if (isEmpty(L) || choice === 'both') apply(r.remote, null, true);
    else if (choice === 'online') {
      const s = get(appState), own = Object.fromEntries(Object.entries(s).filter(([k]) => !(k in L) || (k === 'split' && !r.remote!.split)));
      const next = { v: 1, profile: null, checks: {}, items: [], cats: null, ...own, ...r.remote } as unknown as AppState;
      if (!restore(next)) { localStorage.removeItem(BASE); throw new Stop('storage'); }
      took(); keep(r);
      try { sessionStorage.setItem(RESTORED_FLAG, 'Signed in'); } catch { /* only a message */ }
      location.reload();
      return true;
    }
    took();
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
