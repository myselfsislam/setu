import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canUndoRestore, parseBackup, restore, tidyCopy, undoRestore } from '../../src/lib/backup.ts';
import { createStateCore, type StateLike, type StorageLike } from '../../src/lib/storeModel.ts';
import type { AppState } from '../../src/lib/types.ts';

const KEY = 'setu-v1', COPY = 'setu-v1-before-restore', AT = COPY + '-at', DAY = 864e5;
class Mem implements StorageLike {
  m = new Map<string, string>(); room = Infinity;
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) {
    const used = [...this.m].reduce((n, [key, x]) => n + (key === k ? 0 : x.length), 0);
    if (used + v.length > this.room) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; }
    this.m.set(k, v);
  }
  removeItem(k: string) { this.m.delete(k); }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  get length() { return this.m.size; }
}
const state = (name: string, x: object = {}) => ({ v: 1, profile: { name, salary: 1 }, checks: {}, items: [], cats: null, ...x }) as unknown as AppState;
const mem = (o: Record<string, string>) => { const ls = new Mem(); for (const k in o) ls.m.set(k, o[k]); return ls; };
const fresh = (): StateLike => ({ v: 1 });

test('DEF-016: unreadable saved data is never written over, by any kind of write', () => {
  const good = JSON.stringify(state('A'));
  for (const raw of [good.slice(0, -25), good.replace('"v":1', '"v":2'), 'not json', '[]', JSON.stringify(state('A', { items: { a: 1 } })), '{"v":1,"profile":"x"}']) {
    const ls = mem({ [KEY]: raw }), s = createStateCore<StateLike>(ls, fresh);
    assert.equal(s.broken, true, raw);
    s.looseWrite({ v: 1 }); assert.equal(s.tryUpdate(x => x).ok, false); assert.equal(s.commitUndoable(x => x).ok, false);
    assert.equal(ls.m.get(KEY), raw);
  }
  for (const ls of [mem({}), mem({ [KEY]: '' }), mem({ [KEY]: 'null' }), mem({ [KEY]: good })]) assert.equal(createStateCore<StateLike>(ls, fresh).broken, false);
});
test('a change is applied to what another tab saved, not to an older copy', () => {
  const ls = mem({}), a = createStateCore<StateLike>(ls, fresh);
  ls.m.set(KEY, JSON.stringify(state('B')));
  assert.ok(a.tryUpdate(s => ({ ...s, items: [1] })).ok);
  const now = JSON.parse(ls.m.get(KEY)!); assert.equal(now.profile.name, 'B'); assert.deepEqual(now.items, [1]);
  ls.m.set(KEY, '{"cut'); assert.equal(a.tryUpdate(s => s).ok, false); assert.equal(ls.m.get(KEY), '{"cut');
});
test('DEF-013: damaged backups are refused, real ones are not', () => {
  const bad = [{ items: [null] }, { items: [{ id: '1', amt: 1 }] }, { items: {} }, { cats: { a: 1 } }, { holdings: [1] }, { recur: 'x' }, { profile: [] }, { profile: 'x' },
    { profile: { ukItems: [null] } }, { profile: { indiaItems: {} } }, { profile: { ukDebts: [3] } }, { profile: null }, { v: 2 }, { dismissedNudges: 5 }];
  for (const b of bad) assert.throws(() => parseBackup(JSON.stringify(state('A', b))), JSON.stringify(b));
  for (const t of ['', 'null', '[]', '{"not":"a backup"}']) assert.throws(() => parseBackup(t));
  const ok = state('A', { items: [{ id: '1', date: '2026-12-01', cat: 'other', amt: 2 }], cats: [{ k: 'a', label: 'A', budget: 1 }], extra: { kept: true } });
  assert.deepEqual(parseBackup('\uFEFF' + JSON.stringify(ok) + '\n'), ok);
  assert.ok(parseBackup('{"v":1,"profile":{}}'));
});
test('a restore from the recovery screen never replaces a good copy', () => {
  const good = JSON.stringify(state('Good')), bad = JSON.stringify(state('Bad', { items: [null] }));   // bad parses, but the screens can't draw it
  const ls = mem({ [KEY]: bad, [COPY]: good, [AT]: '5' });
  assert.equal(restore(state('New'), ls, true), true); assert.equal(ls.m.get(COPY), good);
  const s = JSON.parse(ls.m.get(KEY)!) as AppState; assert.equal(String(s.restoredAt), ls.m.get(AT));   // so tidyCopy keeps it
  undoRestore(ls); assert.equal(ls.m.get(KEY), good);
  const none = mem({ [KEY]: bad }); restore(state('New'), none, true); assert.equal(none.m.get(COPY), bad);   // no copy yet: keep what there is
});
test('restore keeps a copy, and undo brings it back exactly', () => {
  const old = JSON.stringify(state('Old')), ls = mem({ [KEY]: old });
  assert.equal(canUndoRestore(ls), false);
  assert.equal(restore(state('New'), ls), true);
  assert.equal(JSON.parse(ls.m.get(KEY)!).profile.name, 'New'); assert.equal(canUndoRestore(ls), true);
  undoRestore(ls);
  assert.deepEqual([...ls.m], [[KEY, old]]);
});
test('restoring over unreadable data never replaces the good copy; with no room nothing changes', () => {
  const old = JSON.stringify(state('Old')), ls = mem({ [KEY]: '{"cut', [COPY]: old, [AT]: '5' });
  restore(state('New'), ls); assert.equal(ls.m.get(COPY), old);
  const full = mem({ [KEY]: old }); full.room = old.length * 2 + 5;
  assert.equal(restore(state('New', { pad: 'x'.repeat(500) }), full), false);
  assert.deepEqual([...full.m], [[KEY, old]]);
  const both = mem({ [KEY]: old, [COPY]: '{"v":1}', [AT]: '5' }); both.room = old.length + 9;
  assert.equal(restore(state('New'), both), false); assert.deepEqual(both.m.get(COPY), '{"v":1}'); assert.equal(both.m.get(KEY), old);
});
test('DEF-010: the copy goes after 7 days, and after "Start over" even if new data is entered', () => {
  const setup = () => { const ls = mem({ [KEY]: JSON.stringify(state('Old')) }); restore(state('New'), ls); return { ls, s: JSON.parse(ls.m.get(KEY)!) as AppState }; };
  let { ls, s } = setup(); const at = s.restoredAt!;
  tidyCopy(s, ls, at + 7 * DAY - 1); assert.ok(ls.m.has(COPY));
  tidyCopy(s, ls, at + 7 * DAY + 1); assert.ok(!ls.m.has(COPY) && !ls.m.has(AT));
  for (const after of [{ v: 1, profile: null, checks: {}, items: [], cats: null } as AppState, state('Someone new')]) {
    ({ ls } = setup()); tidyCopy(after, ls); assert.deepEqual([...ls.m.keys()], [KEY]);
  }
  ls = mem({ [COPY]: '{"v":1}' }); s = state('Old copy'); // left by an earlier version: 7 days from now
  assert.equal(tidyCopy(s, ls, 1000), true); assert.equal(s.restoredAt, 1000); assert.ok(ls.m.has(COPY));
  tidyCopy(s, ls, 1000 + 8 * DAY); assert.ok(!ls.m.has(COPY));
});
