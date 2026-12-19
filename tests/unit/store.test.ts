import { test } from 'node:test';
import assert from 'node:assert/strict';
import { approxStorageBytes, createStateCore, syncEnabled, type StateLike, type StorageLike } from '../../src/lib/storeModel.ts';
import { deleteHolding, removeIndmoney } from '../../src/lib/wealth/holdings.ts';
import { F2 } from './helpers/fixtures.ts';

class FakeStorage implements StorageLike {
  m = new Map<string, string>(); reads: string[] = []; quota = Infinity; broken = false;
  getItem(k: string) { this.reads.push(k); return this.m.get(k) ?? null; }
  setItem(k: string, v: string) {
    if (this.broken) throw new Error('SecurityError');
    if (v.length > this.quota) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; }
    this.m.set(k, v);
  }
  removeItem(k: string) { this.m.delete(k); }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  get length() { return this.m.size; }
}
type S = StateLike & { profile?: unknown };
const fresh = (): S => ({ v: 1 });

test('Q2: undo restores pre-commit holdings byte-identically; refused after any other write or reload', () => {
  const ls = new FakeStorage(); ls.m.set('setu-v1', JSON.stringify({ v: 1, profile: { x: 1 }, holdings: F2() }));
  const s = createStateCore<S>(ls, fresh), before = ls.m.get('setu-v1');
  const c = s.commitUndoable(st => ({ ...st, holdings: removeIndmoney(st.holdings ?? []).holdings }));
  assert.ok(c.ok); assert.equal(s.state.holdings?.length, 2);
  assert.deepEqual(s.undo(c.token), { ok: true }); assert.equal(ls.m.get('setu-v1'), before);
  const c2 = s.commitUndoable(st => ({ ...st, holdings: deleteHolding(st.holdings ?? [], 'c1').holdings }));
  assert.ok(c2.ok); s.tryUpdate(st => ({ ...st, profile: { x: 2 } }));
  assert.deepEqual(s.undo(c2.token), { ok: false, reason: 'changed' });
  const c3 = s.commitUndoable(st => st); assert.ok(c3.ok); s.reload();
  assert.deepEqual(s.undo(c3.token), { ok: false, reason: 'changed' });
  const c4 = s.commitUndoable(st => st); assert.ok(c4.ok); s.looseWrite({ ...s.state }); // existing patch/update flows bump too
  assert.deepEqual(s.undo(c4.token), { ok: false, reason: 'changed' });
});
test('Q2: a price that arrives after a removal does not stop Undo; another tab\'s change still does', () => {
  const ls = new FakeStorage(); ls.m.set('setu-v1', JSON.stringify({ v: 1, holdings: F2() }));
  const s = createStateCore<S>(ls, fresh), n = s.state.holdings!.length;
  const del = () => { const c = s.commitUndoable(st => ({ ...st, holdings: deleteHolding(st.holdings ?? [], 'c1').holdings })); assert.ok(c.ok); return c.token; };
  const t = del(); assert.ok(s.tryUpdate(st => ({ ...st, px: 1 }) as S, true).ok); assert.deepEqual(s.undo(t), { ok: true });
  assert.equal(s.state.holdings!.length, n); assert.equal((s.state as S & { px: number }).px, 1, 'the new price is kept');
  const t2 = del(); ls.m.set('setu-v1', JSON.stringify({ ...s.state, profile: { x: 9 } })); s.tryUpdate(st => st, true);
  assert.deepEqual(s.undo(t2), { ok: false, reason: 'changed' });
});
test('Q2: undo of a commit on a state without holdings removes the key again', () => {
  const ls = new FakeStorage(), s = createStateCore<S>(ls, fresh);
  const c = s.commitUndoable(st => ({ ...st, holdings: F2() }));
  assert.ok(c.ok); assert.deepEqual(s.undo(c.token), { ok: true });
  assert.equal('holdings' in s.state, false);
});
test('Q6: quota failure leaves memory and storage unchanged; other errors -> unknown; storageOk probe creates no key', () => {
  const ls = new FakeStorage(); ls.m.set('setu-v1', JSON.stringify({ v: 1, holdings: [] })); ls.m.set('setu-sync', 'SESSION');
  const s = createStateCore<S>(ls, fresh), bytes = ls.m.get('setu-v1'), rev = s.revision;
  ls.quota = 10;
  assert.deepEqual(s.tryUpdate(st => ({ ...st, holdings: F2() })), { ok: false, reason: 'quota' });
  assert.deepEqual(s.commitUndoable(st => ({ ...st, holdings: F2() })), { ok: false, reason: 'quota' });
  assert.equal(ls.m.get('setu-v1'), bytes); assert.deepEqual(s.state.holdings, []); assert.equal(s.revision, rev);
  assert.equal(s.probeStorage(), false); ls.quota = Infinity; assert.equal(s.probeStorage(), true);
  ls.broken = true; assert.deepEqual(s.tryUpdate(st => st), { ok: false, reason: 'unknown' }); ls.broken = false;
  assert.deepEqual([...ls.m.keys()].sort(), ['setu-sync', 'setu-v1']);
  const empty = new FakeStorage(); assert.equal(createStateCore<S>(empty, fresh).probeStorage(), true); assert.equal(empty.length, 0);
});
test('looseWrite keeps main persist() semantics: storage error swallowed, memory still moves', () => {
  const ls = new FakeStorage(), s = createStateCore<S>(ls, fresh);
  ls.quota = 1;
  s.looseWrite({ v: 1, profile: { a: 1 } });
  assert.deepEqual(s.state, { v: 1, profile: { a: 1 } }); assert.equal(ls.m.has('setu-v1'), false);
});
test('corrupt or foreign setu-v1 -> fresh state (main loadState behaviour)', () => {
  for (const raw of ['{not json', JSON.stringify({ v: 2 }), 'null']) {
    const ls = new FakeStorage(); ls.m.set('setu-v1', raw);
    assert.deepEqual(createStateCore<S>(ls, fresh).state, { v: 1 });
  }
});
test('Q10: syncEnabled never reads setu-sync; approxStorageBytes skips its value', () => {
  const ls = new FakeStorage(); ls.m.set('setu-v1', 'abcd'); ls.m.set('setu-sync', 'SESSION-TOKEN');
  ls.reads = [];
  assert.equal(syncEnabled(ls), true);
  assert.equal(approxStorageBytes(ls), ('setu-v1'.length + 4 + 'setu-sync'.length) * 2);
  assert.equal(ls.reads.includes('setu-sync'), false);
  ls.m.delete('setu-sync'); assert.equal(syncEnabled(ls), false);
});
