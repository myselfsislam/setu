#!/usr/bin/env node
// Golden-path smoke test in a real browser against the PRODUCTION build (`vite preview`, CSP on), per architecture §14.
// Path (board success metric, guardrail c): legacy-shaped data -> Wealth -> add a Cash ISA and a S&S ISA through the
// lazy ISA editor -> import an INDmoney statement through the lazy import sheet -> combined net worth in £ and ₹ shows
// INDmoney + both ISAs + existing holdings; persists across reload; no horizontal scroll at 375 / 1280 / 1920;
// L-15b retry when the sheet chunk fails; 0 page errors, 0 console errors, 0 CSP violations.
// Hermetic: FX, mfapi and Google Fonts are routed. Prereq: `npm run build`. Usage: node tests/smoke/golden-path.mjs
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { CSV1, F1 } from '../unit/helpers/fixtures.ts';

const PORT = Number(process.env.SMOKE_PORT || 4317);
const BASE = `http://localhost:${PORT}/setu/`;
const gbp = n => '£' + Math.round(n).toLocaleString('en-GB');

// Started directly, not through npx: on Linux, stopping npx leaves the server running and this script never ends.
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--config', 'vite.config.ts', '--port', String(PORT), '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', d => { serverLog += d; });
server.stderr.on('data', d => { serverLog += d; });
const stop = () => { try { server.kill('SIGTERM'); } catch { /* gone */ } };
process.on('exit', stop);

async function waitForServer() {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(BASE)).ok) return; } catch { /* not yet */ }
    await sleep(150);
  }
  throw new Error('vite preview did not start:\n' + serverLog);
}

const problems = [];
let browser;
let step = 'start';
try {
  await waitForServer();
  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  // Seed legacy-shaped data once (F1: Vanguard ISA £15,000, Axis MF ₹5 L with ISIN, EPF ₹8 L); collect CSP violations.
  await ctx.addInitScript(seed => {
    if (!localStorage.getItem('setu-v1')) localStorage.setItem('setu-v1', seed);
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
  }, JSON.stringify({ v: 1, profile: null, checks: {}, items: [], cats: null, holdings: F1() }));
  await ctx.route('https://api.frankfurter.dev/**', r => r.fulfill({ json: { rates: { INR: r.request().url().includes('base=USD') ? 85 : 120 }, date: '2026-12-12' } }));
  await ctx.route('https://api.mfapi.in/**', r => r.fulfill({ json: { data: [] } }));   // the app asks for the price of the live fund; none is known, so its saved value stays
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));

  const page = await ctx.newPage();
  page.on('pageerror', e => problems.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
  const tid = id => page.getByTestId(id);
  const text = async id => (await tid(id).first().textContent()).trim();

  step = 'open Wealth';
  await page.goto(BASE);
  await page.getByRole('tab', { name: 'Wealth' }).click();
  await tid('nw-gbp').waitFor();
  assert.equal(await text('nw-gbp'), gbp(15000 + 1_300_000 / 120), 'F1 net worth equals main formula (NW-3)');
  assert.match(await text('nw-rate'), /£1 = ₹120/);

  step = 'add Cash ISA';
  const today = await page.evaluate(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date()));
  await tid('isa-add').click();
  await tid('isa-provider').fill('Plum');
  await tid('isa-value').fill('8000');
  await tid('isa-aer').fill('4.5');
  await tid('isa-paid').fill('8000');
  await tid('isa-add-row').click();
  await page.getByLabel('Payment 1 amount').fill('3000');
  await page.getByLabel('Payment 1 date').fill(today);
  await tid('isa-save').click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  assert.ok((await text('isa-left')).startsWith(gbp(17000) + ' left until'), 'Cash ISA payment counts toward the shared allowance');

  step = 'add S&S ISA';
  await tid('isa-add').click();
  await page.getByRole('radio', { name: 'Stocks & Shares ISA' }).click();
  await tid('isa-provider').fill('Plum');
  await tid('isa-value').fill('13200');
  await tid('isa-paid').fill('12000');
  await tid('isa-add-row').click();
  await page.getByLabel('Payment 1 amount').fill('2000');
  await page.getByLabel('Payment 1 date').fill(today);
  assert.equal(await text('isa-paid-live'), 'Return: +£1,200 (+10.0%)');
  await tid('isa-save').click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  assert.ok((await text('isa-left')).startsWith(gbp(15000) + ' left until'));
  assert.equal(await text('src-isa'), gbp(15000 + 8000 + 13200), 'ISAs = legacy Vanguard ISA + Cash ISA + S&S ISA (typed balances, ISA-1b)');

  step = 'import INDmoney statement';
  await tid('ind-import').click();
  await tid('imp-file').setInputFiles({ name: 'INDmoney_holdings.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV1) });
  await tid('imp-count-new').waitFor();
  assert.equal(await text('imp-count-new'), '5 new');
  assert.equal(await text('imp-count-overlap'), '1 already in Setu', 'Axis MF ISIN overlap skipped by default (IND-7)');
  assert.equal(await text('imp-count-skipped'), '2 skipped');
  const indInr = 250000 + 180000 + 85000 + 12000 + 1500; // 4 INE rows + AAPL $1,000 @ 85
  const total = 36200 + (1_300_000 + indInr) / 120;
  assert.equal(await text('imp-nw-after'), gbp(total), 'preview shows net worth after import');
  await tid('imp-confirm').click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await tid('toast-undo').waitFor();

  step = 'combined net worth';
  assert.equal(await text('nw-gbp'), gbp(total), 'hero = INDmoney + both ISAs + other holdings');
  assert.equal(await text('src-indmoney'), gbp(indInr / 120));
  assert.equal(await text('src-isa'), gbp(36200));
  assert.ok(/₹/.test(await text('nw-inr')));
  assert.equal(await page.locator('th[scope=row]', { hasText: '<img src=x onerror=alert(1)>' }).count(), 1, 'markup in a statement renders as text (IND-10)');

  step = 'persist + layouts';
  await page.reload();
  await page.getByRole('tab', { name: 'Wealth' }).click();
  assert.equal(await text('nw-gbp'), gbp(total), 'persists in setu-v1 across reload');
  for (const w of [375, 768, 1024, 1280, 1920]) {
    await page.setViewportSize({ width: w, height: 900 });
    for (const tab of ['Home', 'Spending', 'Bills', 'Wealth', 'Settings']) {
      await page.getByRole('tab', { name: tab }).click();
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(over <= 0, `no horizontal scroll at ${w}px on ${tab} (L-1), overflow ${over}px`);
    }
  }
  const navPos = await page.evaluate(() => getComputedStyle(document.querySelector('.nav-shell')).position);
  assert.equal(navPos, 'sticky', 'side nav at 1920');

  step = 'L-15b lazy retry';
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx2.route('https://api.frankfurter.dev/**', r => r.fulfill({ json: { rates: { INR: 120 }, date: '2026-12-12' } }));
  await ctx2.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  let block = true;
  await ctx2.route(/assets\/IsaSheet-[^/]*\.js/, r => (block ? r.abort() : r.continue()));
  const p2 = await ctx2.newPage();
  p2.on('pageerror', e => problems.push('pageerror (retry): ' + e.message));
  await p2.goto(BASE);
  await p2.getByRole('tab', { name: 'Wealth' }).click();
  await p2.getByTestId('isa-add').click();
  await p2.getByTestId('lazy-retry').waitFor();
  block = false;
  await p2.getByTestId('lazy-retry').click();
  await p2.getByTestId('isa-provider').waitFor();
  await ctx2.close();

  step = 'CSP';
  const csp = await page.evaluate(() => window.__csp);
  assert.deepEqual(csp, [], 'no CSP violations');
  assert.deepEqual(problems, [], 'no page or console errors');
  console.log('smoke golden-path: PASS (ISA x2 + INDmoney import -> ' + gbp(total) + '; 375-1920 no h-scroll; L-15b retry; CSP clean)');
} catch (e) {
  console.error(`smoke golden-path: FAIL at step "${step}"\n`, e?.message ?? e);
  if (problems.length) console.error('problems:', problems);
  process.exitCode = 1;
} finally {
  await browser?.close();
  stop();
}
