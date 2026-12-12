import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_GBP_INR, ensureUsdInr, pickGbpInr, readCache, type KV } from '../../src/lib/fx.ts';

const kv = (init: Record<string, string> = {}): KV & { m: Map<string, string> } => {
  const m = new Map(Object.entries(init));
  return { m, getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); } };
};
const json = (body: unknown, ok = true) => (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;
const boom = (async () => { throw new TypeError('offline'); }) as unknown as typeof fetch;

test('NW-6 GBP chain: today cache -> last cache with its date -> 129 default; SEC-D5 band', () => {
  assert.deepEqual(pickGbpInr({ rate: 120, at: '2026-12-12', date: '2026-12-11' }, '2026-12-12'), { rate: 120, at: '2026-12-11', source: 'live' });
  assert.deepEqual(pickGbpInr({ rate: 118, at: '2026-12-01' }, '2026-12-12'), { rate: 118, at: '2026-12-01', source: 'cache' });
  assert.deepEqual(pickGbpInr({ rate: 9999, at: '2026-12-12' }, '2026-12-12'), { rate: DEFAULT_GBP_INR, at: null, source: 'default' });
  assert.deepEqual(pickGbpInr(null, '2026-12-12'), { rate: 129, at: null, source: 'default' });
  assert.equal(readCache(kv({ 'setu-fx': '{bad' }), 'setu-fx'), null);
  assert.deepEqual(readCache(kv({ 'setu-fx': '{"rate":120,"at":"2026-12-12"}' }), 'setu-fx'), { rate: 120, at: '2026-12-12', date: undefined });
});
test('IND-8 ensureUsdInr: live (cached with Frankfurter date) -> today cache hit -> stale cache -> null; band rejects', async () => {
  const ls = kv();
  assert.deepEqual(await ensureUsdInr(undefined, { ls, fetch: json({ rates: { INR: 85 }, date: '2026-12-11' }), today: '2026-12-12' }), { rate: 85, at: '2026-12-11', source: 'live' });
  assert.deepEqual(JSON.parse(ls.m.get('setu-fx-usd')!), { rate: 85, at: '2026-12-12', date: '2026-12-11' });
  assert.deepEqual(await ensureUsdInr(undefined, { ls, fetch: boom, today: '2026-12-12' }), { rate: 85, at: '2026-12-11', source: 'live' });
  assert.deepEqual(await ensureUsdInr(undefined, { ls, fetch: boom, today: '2026-12-20' }), { rate: 85, at: '2026-12-11', source: 'cache' });
  assert.equal(await ensureUsdInr(undefined, { ls: kv(), fetch: boom, today: '2026-12-12' }), null);
  const poisoned = kv();
  assert.equal(await ensureUsdInr(undefined, { ls: poisoned, fetch: json({ rates: { INR: 5000 } }), today: '2026-12-12' }), null);
  assert.equal(poisoned.m.size, 0); // an out-of-band live rate is never cached
});
