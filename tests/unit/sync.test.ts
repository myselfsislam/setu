import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createHash, hkdfSync, pbkdf2Sync } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { asKey, copyId, keysFrom, legacyKey, newKey, open, packWraps, readWraps, ROUNDS, seal, ub64u, unwrapKey, wrapKey } from '../../src/lib/sync/crypto.ts';
import { isEmpty, mergeAll, pick, same, usable, type Shared } from '../../src/lib/sync/merge.ts';

test('the sign-in key matches an independent implementation, and says nothing about the password', async () => {
  const k = await keysFrom(' Me@Example.com ', 'correct horse');
  const master = pbkdf2Sync('correct horse', createHash('sha256').update('setu-account-v2:me@example.com').digest(), 600_000, 32, 'sha256');
  assert.equal(ROUNDS, 600_000);
  assert.equal(k.auth, Buffer.from(hkdfSync('sha256', master, Buffer.alloc(0), 'setu-v2 auth', 32)).toString('base64url'));
  // the other half, worked out separately, opens what `wrap` closed: so the two really are different keys
  const key = newKey(), w = await wrapKey(key, k.wrap), c = Buffer.from(w.c, 'base64url');
  const d = createDecipheriv('aes-256-gcm', Buffer.from(hkdfSync('sha256', master, Buffer.alloc(0), 'setu-v2 wrap', 32)), Buffer.from(w.i, 'base64url')); d.setAuthTag(c.subarray(-16));
  assert.deepEqual(new Uint8Array(Buffer.concat([d.update(c.subarray(0, -16)), d.final()])), key);
  await assert.rejects(async () => { const bad = await unwrapKey([w], await asKey(ub64u(k.auth))); if (!bad) throw new Error('the sign-in key does not open it'); });
  assert.notEqual((await keysFrom('you@example.com', 'correct horse', 10)).auth, (await keysFrom('me@example.com', 'correct horse', 10)).auth);
});
test('several passwords can open one vault; a wrong one opens none; an old salt is not mistaken for wraps', async () => {
  const key = newKey(), a = await keysFrom('a@b.c', 'one', 10), b = await keysFrom('a@b.c', 'two', 10), s = 'AAAAAAAAAAAAAAAAAAAAAA';
  const old = await legacyKey('zero', s), w = readWraps(packWraps([await wrapKey(key, a.wrap), await wrapKey(key, await asKey(old), s)], 'copy-1'))!;
  assert.deepEqual((await unwrapKey(w, a.wrap))!.key, key); assert.equal((await unwrapKey(w, await asKey(old)))!.wrap.s, s); assert.equal(await unwrapKey(w, b.wrap), null);
  assert.equal(readWraps(s), null); assert.equal(readWraps('12345'), null); assert.equal(readWraps('null'), null);
  assert.deepEqual([copyId(packWraps(w, 'copy-1')), copyId(s), copyId('12345'), copyId(undefined), copyId('{"v":2,"w":[]}')], ['copy-1', s, '12345', '', '']);
});
test('data is in the old app\'s format, different every time, and can\'t be altered', async () => {
  const key = newKey(), o = { v: 1, items: [{ id: '1', note: '₹ tea' }] }, s = await seal(o, key), [z, iv, c] = s.split('.');
  assert.equal(z, '1'); assert.notEqual(s, await seal(o, key)); assert.deepEqual(await open(s, key), o);
  const b = Buffer.from(c, 'base64url'), d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url')); d.setAuthTag(b.subarray(-16));
  assert.deepEqual(JSON.parse(gunzipSync(Buffer.concat([d.update(b.subarray(0, -16)), d.final()])).toString()), o);
  b[3] ^= 1; await assert.rejects(open(`1.${iv}.${b.toString('base64url')}`, key)); await assert.rejects(open(s, newKey()));
});

const B = { v: 1, profile: { name: 'A', salary: 10, ukItems: [{ id: 'x', name: 'Tax', amt: 5, day: 1, every: 1 }, { id: 'y', name: 'Gym', amt: 7, day: 1, every: 1 }], bills: 12 }, items: [{ id: '1', amt: 1 }, { id: '2', amt: 2 }], checks: { a: true }, startDate: '2026-02-01' };
const with_ = (f: (o: typeof B) => void): Shared => { const o = structuredClone(B); f(o); return o; };
test('changes from both sides are kept, down to one bill and one field', () => {
  const l = with_(o => { o.profile.salary = 20; o.profile.ukItems.push({ id: 'l', name: 'L', amt: 1, day: 1, every: 1 }); o.items.push({ id: '3', amt: 3 }); });
  const r = with_(o => { o.profile.name = 'B'; o.profile.ukItems[0].amt = 6; o.profile.ukItems.push({ id: 'r', name: 'R', amt: 2, day: 1, every: 1 }); o.items.shift(); o.startDate = '2026-01-01'; });
  for (const m of [mergeAll(l, r, B), mergeAll(r, l, B)]) {
    const p = m.profile as typeof B.profile;
    assert.deepEqual([p.name, p.salary, p.bills], ['B', 20, 16]); assert.deepEqual(p.ukItems.map(x => [x.id, x.amt]).sort(), [['l', 1], ['r', 2], ['x', 6], ['y', 7]]);
    assert.deepEqual((m.items as { id: string }[]).map(x => x.id).sort(), ['2', '3']); assert.equal(m.startDate, '2026-01-01');
  }
});
test('deletions travel; a change beats a deletion; the same change on both sides is one change', () => {
  const del = with_(o => { o.items = o.items.filter(x => x.id !== '2'); }), edit = with_(o => { o.items[1].amt = 9; });
  assert.deepEqual(mergeAll(del, B, B).items, [{ id: '1', amt: 1 }]); assert.deepEqual(mergeAll(B, del, B).items, [{ id: '1', amt: 1 }]);
  assert.deepEqual(mergeAll(del, edit, B).items, [{ id: '1', amt: 1 }, { id: '2', amt: 9 }]); assert.deepEqual(mergeAll(edit, del, B).items, edit.items);
  assert.deepEqual(mergeAll(edit, edit, B), edit);
  assert.equal((mergeAll(with_(o => { o.profile.salary = 1; }), with_(o => { o.profile.salary = 2; }), B).profile as { salary: number }).salary, 1, 'both changed: the first wins');
});
test('merging again changes nothing, with any random edits', () => {
  let seed = 7; const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 400; i++) {
    const edit = () => with_(o => { for (let k = 0; k < 3; k++) [() => o.items.push({ id: 'n' + rnd(6), amt: rnd(9) }), () => o.items.splice(rnd(3), 1), () => { o.profile.salary = rnd(5); }, () => o.profile.ukItems.splice(rnd(3), 1), () => { delete (o.checks as Record<string, boolean>).a; }][rnd(5)](); o.items = o.items.filter((x, j) => o.items.findIndex(y => y.id === x.id) === j); });
    const l = edit(), r = edit(), m = mergeAll(l, r, B);
    assert.ok(same(mergeAll(m, m, m), m)); assert.ok(same(mergeAll(m, r, r), m), 'what the first device uploads'); assert.ok(same(mergeAll(l, m, l), m), 'what a device with no new changes ends up with');
  }
});
test('parts an older version leaves out are kept; device-only parts and odd keys never sync', () => {
  const l = { ...B, split: { amt: 5 } } as Shared;
  assert.deepEqual(mergeAll(l, B as Shared, B as Shared).split, { amt: 5 });
  assert.deepEqual(Object.keys(pick({ ...B, px: {}, lock: true, restoredAt: 1, extra: 1 } as unknown as Shared)).sort(), Object.keys(B).sort());
  mergeAll(with_(() => {}), JSON.parse('{"profile":{"__proto__":{"bad":1},"name":"Z"}}'), B as Shared); assert.equal(({} as { bad?: number }).bad, undefined);
  for (const bad of [null, [], 'x', { v: 2 }, { items: {} }, { items: [null] }, { items: [{ date: 'x' }] }, { profile: [] }, { profile: { ukItems: 3 } }]) assert.equal(usable(bad), false, JSON.stringify(bad));
  assert.equal(usable({ v: 1, profile: null, items: [] }), true); assert.equal(isEmpty({}), true); assert.equal(isEmpty(B as Shared), false);
});
test('budgets changed on two devices are both kept, and their total follows', () => {
  const b = { v: 1, profile: { everyday: 150 }, cats: [{ k: 'food', budget: 100 }, { k: 'fun', budget: 50 }] }, e = (i: number, n: number) => { const o = structuredClone(b); o.cats[i].budget = n; o.profile.everyday = o.cats[0].budget + o.cats[1].budget; return o as Shared; };
  const m = mergeAll(e(0, 111), e(1, 55), b as Shared);
  assert.deepEqual(m.cats, [{ k: 'food', budget: 111 }, { k: 'fun', budget: 55 }]); assert.equal((m.profile as { everyday: number }).everyday, 166);
});
