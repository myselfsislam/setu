import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import type { Holding } from '../../src/lib/types.ts';
import { ImportFail, LIMITS } from '../../src/lib/import/errors.ts';
import { readCsv } from '../../src/lib/import/csv.ts';
import { readXlsx } from '../../src/lib/import/xlsx.ts';
import { toImportRows, findDate, classify } from '../../src/lib/import/headers.ts';
import { planImport } from '../../src/lib/import/plan.ts';
import { applyImport } from '../../src/lib/import/apply.ts';
import { resolveLegacyMfIsins } from '../../src/lib/import/overlap.ts';
import { templateCsv } from '../../src/lib/import/template.ts';
import { readStatement } from '../../src/lib/import/index.ts';
import { netWorth } from '../../src/lib/wealth/networth.ts';
import { safeJsonParse } from '../../src/lib/safety.ts';
import { CSV1, F1, FX, SETU_T, TODAY } from './helpers/fixtures.ts';
import { sheetXml, workbookXml, xlsx, zip } from './helpers/zip.ts';

before(() => { (globalThis as { DOMParser?: unknown }).DOMParser = new JSDOM('').window.DOMParser; });
let n = 0;
const newId = () => 'new' + ++n;
const csv = (t: string) => toImportRows([{ sheet: 'csv', rows: readCsv(t) }], 'csv');
const fails = (code: string, limit?: number) => (e: unknown) => e instanceof ImportFail && e.code === code && (limit === undefined || e.limit === limit);
const file = (data: string | Uint8Array | ArrayBuffer, name: string, type = '') => {
  const b = new Blob([data as BlobPart], { type });
  return { name, type, size: b.size, arrayBuffer: () => b.arrayBuffer() };
};
const MF_XLSX = () => xlsx([{ name: 'Mutual Funds', rows: [
  ['Holding Statement as on 12-12-2026'], [],
  ['Scheme Name', 'ISIN', 'Folio No', 'Units', 'Invested Amount', 'Current Value'],
  ['Navi Nifty 50 Index Fund Direct Growth', 'INF959L01FG4', '123', 1000, 1800000, 2000000],
  ['HDFC Flexi Cap Fund Direct Growth', 'INF179K01UT0', '456', 100, 900000, 1000000],
  ['Total', null, null, null, 2700000, 3000000]] }]);

test('IND parse: headers after title rows, classes, USD, totals row, zero units, asOf, XSS text kept literal', () => {
  const p = csv('﻿' + CSV1);
  assert.equal(p.asOf, '2026-12-12');
  assert.deepEqual(p.rows.map(r => r.ac), ['in_stock', 'in_stock', 'in_mf', 'us_stock', 'in_stock', 'in_stock']);
  assert.deepEqual(p.skipped.map(s => s.reason).sort(), ['total-row', 'zero-units']);
  const us = p.rows.find(r => r.sym === 'AAPL')!;
  assert.deepEqual([us.ccy, us.value], ['USD', 1000]);
  assert.equal(p.rows[4].name, '<img src=x onerror=alert(1)>');      // IND-10: literal text
  assert.equal(p.rows[5].name, '=HYPERLINK("http://evil")');
});
test('IND-4..IND-8 plan/apply: add, overlap skipped by default, idempotent re-import, newer statement, USD->INR', () => {
  const f1 = F1(), p = csv(CSV1), plan = planImport(f1, p, FX, TODAY);
  assert.deepEqual([plan.add.length, plan.overlap.length, plan.update.length, plan.remove.length], [5, 1, 0, 0]);
  assert.equal(plan.add.find(i => i.row.sym === 'AAPL')!.valueInr, 85_000);
  assert.deepEqual(plan.usd, { rate: 85, at: '2026-12-12', source: 'live' });
  const H1 = applyImport(f1, plan, { includeOverlap: new Set(), today: TODAY, newId });
  assert.equal(H1.length, 3 + 5);
  for (const h of f1) assert.equal(H1.find(x => x.id === h.id), h);      // same object: untouched
  const imp = H1.filter(h => h.src === 'indmoney');
  assert.ok(imp.every(h => h.cty === 'in' && h.rate === 0 && h.asOf === '2026-12-12' && h.ac && h.xid && h.provider === 'INDmoney'));
  assert.deepEqual(H1.find(h => h.sym === 'AAPL')!.usd, { value: 1000, paid: 1000, rate: 85, at: '2026-12-12' });
  assert.equal(netWorth(H1, 120).inValInr, 500000 + 800000 + 250000 + 180000 + 85000 + 12000 + 1500);
  const plan2 = planImport(H1, p, FX, TODAY);                               // IND-5
  assert.deepEqual([plan2.add.length, plan2.update.length, plan2.unchanged.length, plan2.remove.length], [0, 0, 5, 0]);
  const H2 = applyImport(H1, plan2, { includeOverlap: new Set(), today: TODAY, newId });
  assert.deepEqual(H2, H1);
  const CSV2 = CSV1.replace('TCS,50,150000,180000', 'TCS,50,150000,190000')
    .replace(/\r\nEquity,"=HYPERLINK.*?\r\n/, '\r\nEquity,Infosys New,INE999Z01011,NEWCO,3,3000,3300,\r\n')
    .replace('Statement date: 12 Dec 2026', 'Statement date: 13 Dec 2026');
  const plan3 = planImport(H2, csv(CSV2), FX, '2026-12-13');               // IND-6
  assert.deepEqual([plan3.add.length, plan3.update.length, plan3.remove.length], [1, 1, 1]);
  const H3 = applyImport(H2, plan3, { includeOverlap: new Set(), today: '2026-12-13', newId });
  for (const h of f1) assert.deepEqual(H3.find(x => x.id === h.id), h);
  const tcs = H3.find(h => h.sym === 'TCS')!;
  assert.deepEqual(tcs.hist, [['2026-12-12', 180000], ['2026-12-13', 190000]]);
  assert.equal(tcs.id, H2.find(h => h.sym === 'TCS')!.id);                // ids kept: legacy autopilot refs survive
  const H4 = applyImport(f1, plan, { includeOverlap: new Set([plan.overlap[0].xid]), today: TODAY, newId });
  assert.equal(H4.length, 3 + 6);
});
test('IND-8: USD-only row without a rate -> usd-no-rate skip, never a guessed value', () => {
  const plan = planImport([], csv(CSV1), { ...FX, usdInr: null, usdAt: null, usdSource: null }, TODAY);
  assert.ok(plan.skipped.some(s => s.reason === 'usd-no-rate'));
  assert.equal(plan.usd, null);
});
test('removal is scoped to the classes the file covers (an MF-only file never removes stocks)', async () => {
  const H1 = applyImport([], planImport([], csv(CSV1), FX, TODAY), { includeOverlap: new Set(), today: TODAY, newId });
  const mfOnly = toImportRows(await readXlsx(MF_XLSX()), 'xlsx');
  assert.deepEqual(mfOnly.classes, ['in_mf']);
  const plan = planImport(H1, mfOnly, FX, TODAY);
  assert.deepEqual(plan.remove.map(h => h.ac), ['in_mf']);
  assert.equal(plan.add.length, 2);
  assert.equal(plan.totals.in_mf, 3_000_000);
});
test('xlsx port: header after title rows, total row skipped, asOf "as on dd-mm-yyyy", sheets in numeric order', async () => {
  const p = toImportRows(await readXlsx(MF_XLSX()), 'xlsx');
  assert.deepEqual([p.asOf, p.rows.length, p.skipped[0].reason, p.rows[0].sheet], ['2026-12-12', 2, 'total-row', 'Mutual Funds']);
  const names = Array.from({ length: 11 }, (_, i) => `S${i + 1}`);
  const multi = zip([{ name: 'xl/workbook.xml', data: workbookXml(names) },
    ...names.map((_, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml([['Name', 'Current Value'], [`F${i + 1}`, i + 1]]) }))]);
  const t = await readXlsx(multi);
  assert.deepEqual(t.map(x => x.sheet), names);                           // sheet10 after sheet9 (legacy sorted as text)
  const stored = zip([{ name: 'xl/worksheets/sheet1.xml', data: sheetXml([['Name', 'Current Value'], ['A', 5]]), store: true }]);
  assert.equal(toImportRows(await readXlsx(stored), 'xlsx').rows[0].value, 5);
});
test('SEC-4 zip bomb: honest and lying headers both rejected fast', async () => {
  const big = Buffer.alloc(60 * 1024 * 1024, 0x20);
  for (const lie of [undefined, 1000]) {
    const t = performance.now();
    await assert.rejects(readXlsx(zip([{ name: 'xl/worksheets/sheet1.xml', data: big, lieUsz: lie }])), fails('zip-bomb'));
    assert.ok(performance.now() - t < 3000);
  }
});
test('IND-9 malformed: no headers, too many rows, not a zip', async () => {
  assert.throws(() => csv('foo,bar\n1,2\n'), fails('no-headers'));
  const big = 'Name,ISIN,Units,Current Value\n' + Array.from({ length: 100_000 }, (_, i) => `X${i},INE${String(i).padStart(8, '0')}1,1,1`).join('\n');
  assert.throws(() => readCsv(big), fails('too-many-rows', LIMITS.rows));
  await assert.rejects(readXlsx(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]).buffer), fails('unreadable'));
});
test('IND-7 overlap: legacy src stk by NSE symbol, legacy linked MF via resolved ISIN map; overlapBy', () => {
  const legacy: Holding[] = [
    { id: 'L1', name: 'Axis', cty: 'in', type: 'mf', value: 1, paid: 1, src: 'mf', isin: 'INF846K01EW2' },
    { id: 'L2', name: 'TCS', cty: 'in', type: 'shares', value: 1, paid: 1, src: 'stk', code: 'tcs' },
    { id: 'L3', name: 'Navi', cty: 'in', type: 'mf', value: 1, paid: 1, src: 'mf', code: '149039' }];
  const parsed = csv('asset_class,name,isin,symbol,units,invested,current_value,currency,as_of\n' +
    'in_mf,Axis,INF846K01EW2,,1,1,10,INR,\nin_stock,TCS,,TCS,1,1,10,INR,\nin_mf,Navi,INF959L01FG4,,1,1,10,INR,');
  const p = planImport(legacy, parsed, FX, TODAY, new Map([['INF959L01FG4', 'L3']]));
  assert.deepEqual(p.overlap.map(o => [o.overlapWith?.id, o.overlapBy]), [['L1', 'isin'], ['L2', 'symbol'], ['L3', 'resolved']]);
});
test('Q8: resolveLegacyMfIsins reports progress, runs <= 4 at once, keeps partial results at the budget', async () => {
  const H: Holding[] = Array.from({ length: 6 }, (_, i) => ({ id: 'm' + i, name: 'f', cty: 'in', type: 'mf', value: 1, paid: 1, src: 'mf', code: String(100 + i) }));
  let live = 0, peak = 0;
  const prog: [number, number][] = [], urls: string[] = [];
  const fetchJson = async (url: string) => {
    urls.push(url); live++; peak = Math.max(peak, live);
    await new Promise(r => setTimeout(r, url.endsWith('105/latest') ? 400 : 5)); live--;
    return { meta: { isin_growth: 'INF000000' + /mf\/(\d+)/.exec(url)![1] } };
  };
  const m = await resolveLegacyMfIsins(H, { onProgress: (d, t) => prog.push([d, t]) }, fetchJson, 150);
  assert.ok(peak <= 4); assert.deepEqual(prog[0], [0, 6]); assert.equal(m.size, 5); assert.equal(m.get('INF000000100'), 'm0');
  assert.ok(urls.every(u => /^https:\/\/api\.mfapi\.in\/mf\/\d+\/latest$/.test(u)));       // IND-11: scheme codes only
  const none = await resolveLegacyMfIsins([], {}, fetchJson);
  assert.equal(none.size, 0);
});
test('IND-12 Setu CSV template round-trips; unknown class code skipped', () => {
  const p = csv(SETU_T);
  assert.equal(p.format, 'setu-csv');
  assert.deepEqual(p.rows.map(r => [r.ac, r.ccy, r.value, r.asOf]),
    [['in_stock', 'INR', 25000, '2026-12-12'], ['us_stock', 'USD', 1000, '2026-12-12'], ['in_other', 'INR', 6000, '2026-12-12']]);
  assert.equal(planImport([], p, FX, TODAY).totalInr, 25000 + 85000 + 6000);
  const t = csv(templateCsv());
  assert.equal(t.format, 'setu-csv'); assert.equal(t.rows.length, 4); assert.equal(t.skipped.length, 0);
  assert.deepEqual(csv(SETU_T.replace('in_other,Gold', 'crypto,Gold')).skipped.map(s => s.reason), ['unknown-class']);
});
test('perf: 20,000-row statement parse + plan + apply < 1.5 s', () => {
  const rows = 'Name,ISIN,Units,Invested,Current Value\n' + Array.from({ length: 19_990 }, (_, i) => `Fund ${i},INF${String(i).padStart(8, '0')}1,1,90,100`).join('\n');
  const t0 = performance.now();
  const H = applyImport([], planImport([], csv(rows), FX, TODAY), { includeOverlap: new Set(), today: TODAY, newId });
  const t1 = performance.now(), w = netWorth(H, 120), t2 = performance.now();
  assert.equal(H.length, 19_990); assert.equal(w.inValInr, 1_999_000);
  assert.ok(t1 - t0 < 1500, `parse+plan+apply ${t1 - t0} ms`); assert.ok(t2 - t1 < 50, `netWorth ${t2 - t1} ms`);
});
test('findDate and classify', () => {
  assert.equal(findDate('as on 5/4/2027'), '2027-04-05');
  assert.equal(findDate('As of 12 December 2026'), '2026-12-12');
  assert.equal(findDate('nothing'), null);
  assert.equal(classify('', 'US0378331005', '', false), 'us_stock');
  assert.equal(classify('', '', 'US Stocks', false), 'us_stock');
  assert.equal(classify('', '', 'misc', true), 'us_stock');
  assert.equal(classify('', '', 'misc', false), 'in_other');
});

// ───────── SEC-D2 caps ─────────
test('SEC-D2 xlsx: >1,000 entries, >200k sharedStrings -> zip-bomb; DOCTYPE -> unreadable; column 129 -> too-many-cells', async () => {
  const sheet1 = { name: 'xl/worksheets/sheet1.xml', data: sheetXml([['Name', 'Current Value'], ['A', 1]]) };
  await assert.rejects(readXlsx(zip([sheet1, ...Array.from({ length: 1000 }, (_, i) => ({ name: `x/${i}.xml`, data: '<a/>' }))])), fails('zip-bomb', LIMITS.zipEntries));
  await assert.rejects(readXlsx(zip([sheet1, { name: 'xl/sharedStrings.xml', data: '<sst>' + '<si><t>a</t></si>'.repeat(200_001) + '</sst>' }])), fails('zip-bomb', LIMITS.sharedStrings));
  await assert.rejects(readXlsx(zip([{ name: 'xl/worksheets/sheet1.xml', data: '<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol">]><worksheet><sheetData/></worksheet>' }])), fails('unreadable'));
  await assert.rejects(readXlsx(zip([{ name: 'xl/worksheets/sheet1.xml', data: '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="DY1"><v>1</v></c></row></sheetData></worksheet>' }])), fails('too-many-cells', LIMITS.columns));
  await assert.rejects(readXlsx(zip([{ name: 'xl/worksheets/sheet1.xml', data: '<worksheet><sheetData><row' }])), fails('unreadable'));
});
test('SEC-D2 csv: 129 columns and >2,000,000 cells -> too-many-cells; 10 MB single-line cell truncated, fast', () => {
  assert.throws(() => readCsv('a,'.repeat(128) + 'b'), fails('too-many-cells', LIMITS.columns));
  assert.throws(() => readCsv(('1,'.repeat(100) + '1\n').repeat(19_900)), fails('too-many-cells', LIMITS.cells));
  const t0 = performance.now(), rows = readCsv('x'.repeat(10 * 1024 * 1024));
  assert.equal(rows[0][0].length, LIMITS.cellChars);
  assert.throws(() => toImportRows([{ sheet: 'S', rows }], 'csv'), fails('no-headers'));
  assert.ok(performance.now() - t0 < 2000);
});
test('SEC-D2: readXlsx honours AbortSignal at the 1,000-row yield', async () => {
  const buf = xlsx([{ name: 'S', rows: [['Name', 'Current Value'], ...Array.from({ length: 1499 }, (_, i) => [`F${i}`, i + 1])] }]);
  const ac = new AbortController(); ac.abort();
  await assert.rejects(readXlsx(buf, ac.signal), (e: unknown) => (e as Error).name === 'AbortError');
  const ac2 = new AbortController(), p = readXlsx(buf, ac2.signal);
  queueMicrotask(() => ac2.abort());
  await assert.rejects(p, (e: unknown) => (e as Error).name === 'AbortError');
  assert.equal((await readXlsx(buf))[0].rows.length, 1500);
});
test('SEC-D3: header __proto__/constructor and paste-JSON __proto__ cannot pollute or set src', () => {
  const parsed = csv('__proto__,constructor,name,current value\nmf,x,Fund A,100');
  assert.equal(({} as Record<string, unknown>).src, undefined); assert.equal(parsed.rows.length, 1);
  const out = applyImport([], planImport([], parsed, FX, TODAY), { includeOverlap: new Set(), today: TODAY, newId: () => 'n1' });
  assert.deepEqual([out[0].src, out[0].rate, out[0].cty, out[0].id], ['indmoney', 0, 'in', 'n1']);
  const j = safeJsonParse('{"__proto__":{"src":"mf"},"rows":[{"name":"A","constructor":{"prototype":{"p":1}}}]}') as { rows: object[] };
  assert.equal(({} as Record<string, unknown>).src, undefined); assert.equal(Object.hasOwn(j, '__proto__'), false);
  assert.equal(Object.hasOwn(j.rows[0], 'constructor'), false);
});
test('SEC-D4: sheet names and cells sanitised (bidi, zero-width), markup kept as text', async () => {
  const buf = zip([{ name: 'xl/workbook.xml', data: workbookXml(['&lt;svg onload=alert(1)&gt;‮MF']) },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml([['Name', 'ISIN', 'Current Value'], ['Evil‮gnp.exe​ Fund', 'INF959L01FG4', 100]]) }]);
  const t = await readXlsx(buf);
  assert.equal(t[0].sheet, '<svg onload=alert(1)>MF');
  assert.equal(toImportRows(t, 'xlsx').rows[0].name, 'Evilgnp.exe Fund');
});
test('SEC-D5: 1e308, Infinity, -5, NaN, 2e11 values and 2e9 units -> bad-number; N/A -> bad-number; blank -> invested', () => {
  const head = 'asset_class,name,isin,symbol,units,invested,current_value,currency,as_of\n';
  const p = csv(head + ['1e308', 'Infinity', '-5', 'NaN', '200000000000', 'N/A'].map((v, i) => `in_other,R${i},,,1,1,${v},INR,`).join('\n')
    + '\nin_other,U,,,2000000000,1,10,INR,\nin_other,OK,,,1,1,100000000000,INR,\nin_other,Blank,,,1,700,,INR,\nin_other,Both,,,1,,-,INR,');
  assert.deepEqual(p.rows.map(r => [r.name, r.value]), [['OK', 1e11], ['Blank', 700]]);
  assert.deepEqual(p.skipped.map(s => s.reason), ['bad-number', 'bad-number', 'bad-number', 'bad-number', 'bad-number', 'bad-number', 'bad-number', 'no-value']);
});

// ───────── readStatement gate (architecture §7.3 step 1) ─────────
test('readStatement: empty, too-large, magic bytes decide (pdf named .csv refused, xlsx named .csv read), csv by name/type', async () => {
  await assert.rejects(readStatement(file('', 'a.csv')), fails('empty'));
  await assert.rejects(readStatement({ name: 'a.csv', type: 'text/csv', size: LIMITS.fileBytes + 1, arrayBuffer: async () => new ArrayBuffer(0) }), fails('too-large', LIMITS.fileBytes));
  await assert.rejects(readStatement(file('%PDF-1.7 …', 'statement.pdf', 'application/pdf')), fails('unsupported-type'));
  await assert.rejects(readStatement(file(new Uint8Array([0, 1, 2, 0]), 'x.csv')), fails('unsupported-type'));
  const x = await readStatement(file(MF_XLSX(), 'renamed.csv', 'text/csv'));
  assert.equal(x.format, 'xlsx');
  const c = await readStatement(file(CSV1, 'holdings.csv'));
  assert.deepEqual([c.format, c.rows.length], ['csv', 6]);
  const ac = new AbortController(); ac.abort();
  await assert.rejects(readStatement(file(CSV1, 'h.csv'), ac.signal), (e: unknown) => (e as Error).name === 'AbortError');
});
