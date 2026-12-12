import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOUNDS, fxSane, safeJsonParse, sanitizeText } from '../../src/lib/safety.ts';

test('SEC-D4 sanitizeText: NFC, controls/bidi/zero-width stripped, trimmed, capped; formula prefixes kept', () => {
  assert.equal(sanitizeText('  Café ‮Fund​\u0007 '), 'Café Fund');
  assert.equal(sanitizeText('=HYPERLINK("x")'), '=HYPERLINK("x")');
  assert.equal(sanitizeText('a'.repeat(200)).length, 80);
  assert.equal(sanitizeText(null), ''); assert.equal(sanitizeText(42), '42');
  assert.equal(sanitizeText('x', 0), '');
});
test('SEC-D4 nit fixed: the cap never leaves a lone surrogate', () => {
  const out = sanitizeText('a'.repeat(79) + '😀b');
  assert.equal(Array.from(out).length, 80);
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(out));
  assert.ok(out.endsWith('😀'));
});
test('SEC-D5 fxSane bands and BOUNDS', () => {
  assert.equal(fxSane('gbpInr', 0.01), false); assert.equal(fxSane('gbpInr', 99999), false); assert.equal(fxSane('gbpInr', 120), true);
  assert.equal(fxSane('gbpInr', 50), true); assert.equal(fxSane('gbpInr', 250), true); assert.equal(fxSane('gbpInr', '120'), false);
  assert.equal(fxSane('usdInr', 39.9), false); assert.equal(fxSane('usdInr', 85), true); assert.equal(fxSane('usdInr', NaN), false);
  assert.deepEqual([BOUNDS.valueMax, BOUNDS.unitsMax, BOUNDS.isaAmountMax], [1e11, 1e9, 1_000_000]);
});
test('SEC-D3 safeJsonParse drops __proto__/constructor/prototype at every depth', () => {
  const j = safeJsonParse('{"a":{"__proto__":{"x":1},"b":[{"prototype":2,"c":3}]}}') as { a: { b: Record<string, number>[] } };
  assert.equal(({} as Record<string, unknown>).x, undefined);
  assert.equal(Object.hasOwn(j.a, '__proto__'), false); assert.deepEqual(j.a.b[0], { c: 3 });
});
