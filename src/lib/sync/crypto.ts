// LAZY, pure (Web Crypto only). How an account's password is used, so the server never gets what unlocks the data:
//   password + email --PBKDF2 (600,000 rounds)--> master --HKDF--> "auth": sent to sign in, instead of the password
//                                                       \--HKDF--> "wrap": stays here, opens the vault key
// The vault key is random. The server stores it only in wrapped form, in the row's `salt` column (see Wraps).
// Accounts from the old app sent the password itself and used it directly as the key: legacyKey() opens those once.
const enc = new TextEncoder();
type Bytes = Uint8Array<ArrayBuffer>;
export const b64u = (b: ArrayBuffer | Uint8Array): string => {
  let s = ''; for (const x of new Uint8Array(b)) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const ub64u = (t: string): Bytes => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const random = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));
const aes = (raw: ArrayBuffer | Bytes) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
const stretch = async (pw: string, salt: Bytes, rounds: number) =>
  crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: rounds, hash: 'SHA-256' }, await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']), 256);

export const cleanEmail = (e: string) => e.trim().toLowerCase();
export const ROUNDS = 600_000;
export interface Keys { auth: string; wrap: CryptoKey }
export async function keysFrom(email: string, password: string, rounds = ROUNDS): Promise<Keys> {
  const salt = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode('setu-account-v2:' + cleanEmail(email))));
  const master = await crypto.subtle.importKey('raw', await stretch(password.normalize('NFKC'), salt, rounds), 'HKDF', false, ['deriveBits']);
  const part = (info: string) => crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc.encode('setu-v2 ' + info) }, master, 256);
  return { auth: b64u(await part('auth')), wrap: await aes(await part('wrap')) };
}
/** The key the old app made from the password. */
export const legacyKey = async (password: string, salt: string): Promise<Bytes> => new Uint8Array(await stretch(password, ub64u(salt), 250_000));
export const newKey = () => random(32);

// ── Wraps: {"v":2,"id":…,"w":[{i,c}]}. `id` stays the same for as long as it is the same online copy, whatever its password.
// `s` marks one that opens with the old app's key (its salt), kept only while an account moves over.
export interface Wrap { i: string; c: string; s?: string }
export async function wrapKey(key: Bytes, by: CryptoKey, s?: string): Promise<Wrap> {
  const i = random(12), c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: i }, by, key);
  return { i: b64u(i), c: b64u(c), ...(s ? { s } : {}) };
}
export const packWraps = (w: Wrap[], id: string) => JSON.stringify({ v: 2, id, w });
export const newId = () => b64u(random(12));
/** Which online copy this is. One from the old app is known by its salt, and keeps that name when it moves over. */
export function copyId(salt: string | undefined): string {
  if (!salt) return '';
  try { const o = JSON.parse(salt); if (o?.v === 2) return typeof o.id === 'string' ? o.id : ''; } catch { /* a plain salt */ }
  return salt;
}
/** null: a row the old app made, where the column is just a salt. */
export function readWraps(salt: string): Wrap[] | null {
  try { const o = JSON.parse(salt); return o?.v === 2 && Array.isArray(o.w) ? o.w : null; } catch { return null; }
}
export async function unwrapKey(w: Wrap[], by: CryptoKey): Promise<{ key: Bytes; wrap: Wrap } | null> {
  for (const wrap of w) {
    try { return { key: new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub64u(wrap.i) }, by, ub64u(wrap.c))), wrap }; } catch { /* another password's */ }
  }
  return null;
}
export const asKey = aes;

// ── The data itself: same format as the old app, "<zipped>.<iv>.<ciphertext>"
const pipe = async (b: Bytes, s: ReadableWritablePair<Uint8Array, BufferSource>): Promise<Bytes> =>
  new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(s)).arrayBuffer());
export async function seal(o: unknown, raw: Bytes): Promise<string> {
  const iv = random(12), zip = 'CompressionStream' in globalThis, t = enc.encode(JSON.stringify(o));
  const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(raw), zip ? await pipe(t, new CompressionStream('gzip')) : t);
  return `${zip ? 1 : 0}.${b64u(iv)}.${b64u(c)}`;
}
export async function open(s: string, raw: Bytes): Promise<unknown> {
  const [z, iv, c] = s.split('.');
  const t = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub64u(iv) }, await aes(raw), ub64u(c)));
  return JSON.parse(new TextDecoder().decode(z === '1' ? await pipe(t, new DecompressionStream('gzip')) : t));
}
