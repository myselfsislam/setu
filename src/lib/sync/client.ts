// LAZY. The sign-in session and the requests to Supabase. The ONLY file that reads 'setu-sync' (guards.mjs).
// The session keeps the old app's format, so both versions share one sign-in in the same browser.
export const API = 'https://bdufafdctkrjakmixsuq.supabase.co';
/** Public by design: each signed-in person can reach only their own row (SYNC_SETUP.md). */
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJkdWZhZmRjdGtyamFrbWl4c3VxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI5NTI1NDEsImV4cCI6MjEwODUyODU0MX0.AgpuMqGpagGHG7KrUeAwEE8s1YD_IuMibcDf6OsVMhE';
const KEY = 'setu-sync';
export const BASE = 'setu-sync-base', TOOK = 'setu-sync-took';

export interface Session {
  email: string; uid: string; access: string; refresh: string; exp: number;
  key?: string;    // the vault key
  salt?: string;   // the row's salt column when last read
  v?: 2;           // the password is no longer sent
  last?: number;   // last successful sync
}
export interface Row { salt: string; data: string; updated_at: string }
export interface Tokens { access_token: string; refresh_token: string; expires_in?: number; user?: { id: string; email?: string } }

export const getSession = (): Session | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; } };
/** Throws if storage is full, so nobody is told they're signed in when it wasn't saved. */
export const setSession = (s: Session) => localStorage.setItem(KEY, JSON.stringify(s));
/** TOOK stays: after signing in again, an Undo must still know its data is from before (backup.ts). */
export const forget = () => { for (const k of [KEY, BASE]) try { localStorage.removeItem(k); } catch { /* blocked */ } };
export const sessionFrom = (j: Tokens, email: string): Session =>
  ({ email: j.user?.email || email, uid: j.user?.id ?? '', access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 });

export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }
interface Opts { method?: string; body?: unknown; token?: string }
async function call<T>(path: string, o: Opts = {}): Promise<T> {
  const r = await fetch(API + path, {
    method: o.method ?? 'GET', cache: 'no-store', signal: AbortSignal.timeout(15_000), body: o.body === undefined ? undefined : JSON.stringify(o.body),
    headers: { apikey: ANON, 'Content-Type': 'application/json', ...(o.token ? { Authorization: 'Bearer ' + o.token } : {}), ...(path.startsWith('/rest') && o.method ? { Prefer: 'return=representation' } : {}) },
  });
  const t = await r.text(); let j: Record<string, string> | null = null;
  try { j = t ? JSON.parse(t) : null; } catch { /* not JSON */ }
  if (!r.ok) throw new ApiError(r.status, j?.msg || j?.message || j?.error_description || 'HTTP ' + r.status);
  return j as T;
}

/** A session with a token that still works. A new one is saved only if this session is the saved one. */
export async function fresh(s: Session): Promise<Session> {
  if (Date.now() < s.exp - 60_000) return s;
  const j = await call<Tokens>('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh } });
  const saved = getSession(), n = { ...s, access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
  if (saved?.refresh === s.refresh) setSession({ ...saved, access: n.access, refresh: n.refresh, exp: n.exp });
  return n;
}
// `secret` is the derived sign-in key. Only moving an old account over sends that account's old password, as the old app did.
export const passwordToken = (email: string, secret: string) => call<Tokens>('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password: secret } });
export const signup = (email: string, secret: string) => call<Tokens & { identities?: unknown[] }>('/auth/v1/signup?redirect_to=' + encodeURIComponent(home()), { method: 'POST', body: { email, password: secret } });
export const recover = (email: string) => call<unknown>('/auth/v1/recover?redirect_to=' + encodeURIComponent(home()), { method: 'POST', body: { email } });
export const whoami = (token: string) => call<{ id: string; email: string }>('/auth/v1/user', { token });
export const setSecret = (s: Session, secret: string) => call<unknown>('/auth/v1/user', { method: 'PUT', token: s.access, body: { password: secret } });
export const logout = (s: Session) => call<unknown>('/auth/v1/logout?scope=local', { method: 'POST', token: s.access });
const home = () => location.origin + location.pathname;

const row = (s: Session) => '/rest/v1/vaults?user_id=eq.' + encodeURIComponent(s.uid);
export const getRow = async (s: Session): Promise<Row | null> => (await call<Row[]>(row(s) + '&select=salt,data,updated_at', { token: s.access }))?.[0] ?? null;
/** null: another device saved first, so read again and retry. */
export async function putRow(s: Session, was: Row | null, salt: string, data: string): Promise<Row | null> {
  const body = { salt, data, updated_at: new Date().toISOString() };
  if (was) return (await call<Row[]>(row(s) + '&updated_at=eq.' + encodeURIComponent(was.updated_at), { method: 'PATCH', token: s.access, body }))?.[0] ?? null;
  try { return (await call<Row[]>('/rest/v1/vaults', { method: 'POST', token: s.access, body: { user_id: s.uid, ...body } }))?.[0] ?? null; }
  catch (e) { if (e instanceof ApiError && e.status === 409) return null; throw e; }
}
export const deleteRow = (s: Session) => call<unknown>(row(s), { method: 'DELETE', token: s.access });
/** One tab at a time, so two tabs never use the same refresh token. */
export const oneAtATime = <T>(fn: () => Promise<T>): Promise<T> => (navigator.locks ? navigator.locks.request('setu-sync', fn) as Promise<T> : fn());
