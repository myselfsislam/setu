#!/usr/bin/env node
// Daily loop in a real browser against the PRODUCTION build: Today card, balance / still to pay / match your bank,
// yearly bills, reminders file. Clock frozen at Sat 19 Dec 2026.
// Prereq: `npm run build`. Usage: node tests/smoke/daily.mjs   (DIST= another build folder, SHOTS= save screenshots, BROWSER=webkit|firefox)
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as pw from 'playwright-core';

const PORT = Number(process.env.SMOKE_PORT || 4318), BASE = `http://localhost:${PORT}/setu/`, SHOTS = process.env.SHOTS;
const args = ['node_modules/vite/bin/vite.js', 'preview', '--config', 'vite.config.ts', '--port', String(PORT), '--strictPort'];
if (process.env.DIST) args.push('--outDir', process.env.DIST);
// Started directly, not through npx: on Linux, stopping npx leaves the server running and this script never ends.
const server = spawn(process.execPath, args, { stdio: 'ignore' });
process.on('exit', () => server.kill('SIGTERM'));

const seed = {
  v: 1, checks: {}, cats: null, startDate: '2026-11-01', holdings: [],
  profile: { name: 'Test', salary: 55000, pension: 5, payday: 1, fx: 125, rent: 1000, rentDay: 1, everyday: 600, moved: '2025-01-10',
    ukItems: [{ id: 'ct', name: 'Council tax', amt: 150, day: 22, every: 1, from: '' }, { id: 'car', name: 'Car insurance', amt: 600, day: 10, every: 12, from: '2026-03' }],
    indiaItems: [{ id: 'fam', name: 'Family', amt: 25000, kind: 'cost', src: 'uk', day: 5 }, { id: 'lic', name: 'LIC', amt: 5000, kind: 'cost', src: 'in', day: 5 }] },
  items: [{ id: 'a', date: '2026-12-02', cat: 'groceries', amt: 470, note: 'Shop' }, { id: 'b', date: '2026-12-19', cat: 'eating', amt: 4, note: 'Coffee' }, { id: 'c', date: '2026-12-15', cat: 'transport', amt: 36 }],
  months: { '2026-12': { salary: 3400, carry: 100 } }, credits: [{ id: 'cr', date: '2026-12-03', amt: 25, type: 'refund' }],
};
const problems = [];
let browser, step = 'start';
try {
  for (let i = 0; ; i++) { try { if ((await fetch(BASE)).ok) break; } catch { /* not yet */ } assert.ok(i < 100, 'preview did not start'); await sleep(150); }
  browser = await pw[process.env.BROWSER || 'chromium'].launch();
  const open = async (data, opts = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/London', locale: 'en-GB', acceptDownloads: true, serviceWorkers: 'block', ...opts });
    ctx.setDefaultTimeout(6000);
    await ctx.addInitScript(d => { if (!localStorage.getItem('setu-v1')) localStorage.setItem('setu-v1', d); }, JSON.stringify(data));
    await ctx.route(u => u.hostname !== 'localhost', r => (r.request().url().includes('frankfurter') ? r.fulfill({ json: { rates: { INR: 125 }, date: '2026-12-18' } }) : r.fulfill({ status: 200, contentType: 'text/css', body: '' })));
    const page = await ctx.newPage();
    await page.clock.install({ time: new Date('2026-12-19T10:00:00Z') });
    page.on('pageerror', e => problems.push(e.message));
    page.on('console', m => { if (m.type() === 'error') problems.push(m.text()); });
    return page;
  };
  const page = await open(seed);
  const tid = async id => (await page.getByTestId(id).textContent()).trim().replace(/\s+/g, ' ');
  const shot = async (name, p = page) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };
  const tab = n => page.getByRole('tab', { name: n }).click();
  const hero = () => page.locator('.balance-gbp').textContent();

  step = 'balance';
  await page.goto(BASE);
  // 3400 + 100 + 25 - rent 1000 - family 200 - spent 510; council tax £150 still to come; car insurance is not a December bill
  assert.equal(await hero(), '£1,815');
  assert.match(await tid('still-to-pay'), /1 bill · next: Council tax, 22 Dec.*£150/);
  assert.equal(await tid('after-bills'), '£1,665');
  assert.equal(await tid('month-end'), '£1,343'); // £510 over 19 days, 12 days to go

  step = 'today card';
  // £600 budget, £506 spent before today, 13 days left: £7.23 a day, £4 spent
  assert.equal(await tid('today-left'), '£3.23 left for today');
  assert.match(await tid('today-spent'), /^£4.00 spent today/);
  await shot('home-390');
  await page.getByRole('button', { name: '+ Add spending' }).click();
  await page.getByLabel('Amount in pounds').fill('10');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  assert.equal(await tid('today-left'), '£6.77 over for today');
  assert.equal(await hero(), '£1,805');

  step = 'match your bank';
  await page.getByRole('button', { name: /Doesn’t match your bank/ }).click();
  await page.getByLabel('What does your bank app say?').fill('1,700.50');
  await shot('home-match-390');
  await page.getByRole('button', { name: 'Match', exact: true }).click();
  assert.equal(await hero(), '£1,701');
  await page.getByRole('button', { name: 'Remove adjustment' }).click();
  assert.equal(await hero(), '£1,805');

  step = 'ticking a bill moves the balance';
  await page.getByTestId('still-to-pay').click();
  await page.getByRole('button', { name: 'Mark as paid: Council tax' }).click();
  await tab('Home');
  assert.equal(await hero(), '£1,655');
  assert.match(await tid('still-to-pay'), /No UK bills left this month.*£0/);
  await tab('Bills');
  await page.getByRole('button', { name: 'Mark as unpaid: Council tax' }).click();

  step = 'reminders';
  await page.getByText('Log my spending, every day').click();
  await shot('bills-390');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save calendar file' }).click()]);
  assert.equal(dl.suggestedFilename(), 'setu-reminders.ics');
  const ics = readFileSync(await dl.path(), 'utf8');
  assert.equal(ics.match(/BEGIN:VEVENT/g).length, 7); // rent, council tax, car, family, LIC, pay day, daily
  assert.match(ics, /DTSTART;VALUE=DATE:20261222\r\n[^]*?SUMMARY:Council tax due/);
  assert.match(ics, /DTSTART;VALUE=DATE:20270310\r\nRRULE:FREQ=MONTHLY;INTERVAL=12/);
  if (SHOTS) await dl.saveAs(`${SHOTS}/setu-reminders.ics`);

  step = 'yearly bill asks for its month';
  await tab('Settings');
  await page.getByRole('button', { name: 'Add a bill' }).click();
  await page.getByPlaceholder('e.g. Council Tax, Netflix').fill('TV licence');
  await page.getByRole('dialog').locator('input[type=number]').fill('180');
  await page.getByRole('dialog').locator('select').nth(1).selectOption('12');
  const add = page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true });
  assert.ok(await add.isDisabled(), 'needs a month first');
  await page.getByLabel('Next taken in').selectOption('2027-02');
  await shot('settings-bill-390');
  await add.click();
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('setu-v1')).profile.ukItems);
  assert.equal((await saved()).find(x => x.name === 'TV licence').from, '2027-02');
  await page.getByRole('button', { name: /Car insurance/ }).click(); // open and save unchanged: earlier months must not move
  assert.equal(await page.getByLabel('Next taken in').inputValue(), '2027-03');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  assert.equal((await saved()).find(x => x.id === 'car').from, '2026-03');

  step = 'midnight';
  await tab('Home');
  await page.clock.runFor(15 * 3600_000);
  assert.match(await tid('today-spent'), /^£0.00 spent today/);

  step = 'paid early';
  const pay25 = { ...seed, profile: { ...seed.profile, payday: 25 }, months: { '2026-11': { salary: 3400, carry: 100 } } };
  const ep = await open(pay25), eh = () => ep.locator('.balance-gbp').textContent(), link = ep.getByRole('button', { name: 'Got paid early?' }), dlg = ep.getByRole('dialog');
  await ep.setViewportSize({ width: 320, height: 640 });
  await ep.goto(BASE);
  assert.equal(await eh(), '£1,815');
  await ep.getByRole('button', { name: 'Change money in' }).click(); // the current month's form points the right way
  await ep.getByLabel('Date it arrived').fill('2026-12-19');
  await dlg.getByRole('button', { name: 'Save', exact: true }).click();
  assert.match(await dlg.getByRole('alert').textContent(), /Got paid early/);
  await ep.keyboard.press('Escape');
  await link.click();
  assert.equal(await ep.getByLabel('Date it arrived').inputValue(), '2026-12-19');
  assert.equal(await ep.getByLabel('Left from last month').inputValue(), '1819'); // the £4 coffee today moves to the new month
  await ep.getByLabel('Date it arrived').fill('2026-12-20');
  await dlg.getByRole('button', { name: 'Save', exact: true }).click();
  assert.match(await dlg.getByRole('alert').textContent(), /can’t be after today/);
  await ep.getByLabel('Date it arrived').fill('2026-12-18');
  assert.equal(await dlg.getByRole('alert').count(), 0);
  await ep.getByLabel('Salary you received').fill('3500');
  await shot('early-320', ep);
  await dlg.getByRole('button', { name: 'Save', exact: true }).click();
  await dlg.waitFor({ state: 'detached' });
  assert.equal(await eh(), '£5,315');
  assert.match(await ep.locator('.month-pill').textContent(), /Dec 2026/);
  assert.equal(await link.count(), 0);
  const months = await ep.evaluate(() => JSON.parse(localStorage.getItem('setu-v1')).months);
  assert.deepEqual(months, { '2026-11': { salary: 3400, carry: 100 }, '2026-12': { salary: 3500, carry: 1819, paidOn: '2026-12-18' } });
  await ep.getByRole('button', { name: 'Previous month' }).click();
  assert.equal(await link.count(), 0); // only offered for the month you're in
  // A bill due around the early date is listed once, and correcting the pay date afterwards leaves the balance right
  const mv = await open({ ...pay25, profile: { ...pay25.profile, ukItems: [{ id: 'tv', name: 'Hoichoi', amt: 7.79, day: 18, every: 1, from: '' }] } }), mh = () => mv.locator('.balance-gbp').textContent();
  const md = mv.getByRole('dialog'), mSave = async () => { await md.getByRole('button', { name: 'Save', exact: true }).click(); await md.waitFor({ state: 'detached' }); }, rows = () => mv.locator('.bill-row', { hasText: 'Hoichoi' });
  await mv.goto(BASE);
  assert.equal(await mh(), '£1,807'); // 3400 + 100 + 25 - 1000 - 200 - 7.79 - 510
  await mv.getByRole('button', { name: 'Got paid early?' }).click();
  await mv.getByLabel('Salary you received').fill('3500');
  await mv.getByLabel('Date it arrived').fill('2026-12-18');
  await mSave();
  assert.equal(await mh(), '£5,307');
  await mv.getByRole('tab', { name: 'Bills' }).click();
  assert.deepEqual(await rows().locator('.bill-meta').allInnerTexts(), ['Was due 18 Dec', 'Due 18 Jan']);
  await mv.getByRole('button', { name: 'Previous month' }).click();
  assert.equal(await rows().count(), 0);
  await mv.getByRole('button', { name: 'Next month' }).click();
  await mv.getByRole('tab', { name: 'Home' }).click();
  await mv.getByRole('button', { name: 'Change money in' }).click();
  await mv.getByLabel('Date it arrived').fill('2026-12-19');
  assert.equal(await mv.getByLabel('Left from last month').inputValue(), '1811.21'); // the bill is back in the month before
  await mSave();
  assert.equal(await mh(), '£5,307');
  await mv.getByRole('tab', { name: 'Bills' }).click();
  assert.deepEqual(await rows().locator('.bill-meta').allInnerTexts(), ['Due 18 Jan']);
  // More than two weeks before pay day it isn't offered
  const far = await open({ ...pay25, profile: { ...pay25.profile, payday: 5 } });
  await far.goto(BASE);
  await far.getByTestId('today-left').waitFor();
  assert.equal(await far.getByRole('button', { name: 'Got paid early?' }).count(), 0);

  step = 'editing a bill already ticked as paid';
  const elec = await open({ ...seed, profile: { ...seed.profile, ukItems: [{ id: 'el', name: 'Electricity', amt: 54, day: 5, every: 1, from: '' }] },
    pay: { '2026-11': { 'uk:el': { st: 'paid', amt: 54 } }, '2026-12': { rent: { st: 'paid', amt: 1000 } } } });
  await elec.goto(BASE);
  const go = n => elec.getByRole('tab', { name: n }).click(), row = n => elec.locator('.bill-row', { hasText: n }).locator('.bill-amt b').textContent();
  await go('Bills');
  await elec.getByRole('button', { name: 'Mark as unpaid: Electricity' }).click();
  await elec.getByRole('button', { name: 'Mark as paid: Electricity' }).click();
  await go('Settings');
  await elec.getByRole('button', { name: /Electricity/ }).click();
  await elec.getByRole('dialog').locator('input[type=number]').first().fill('37');
  await elec.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await go('Bills');
  assert.equal(await row('Electricity'), '£37.00');
  await go('Settings');
  await elec.getByLabel('Monthly rent').fill('1100');
  await elec.getByLabel('Monthly rent').blur();
  await go('Bills');
  assert.equal(await row('Rent'), '£1,100.00');
  await elec.reload();
  await go('Bills');
  assert.equal(await row('Electricity'), '£37.00');
  await elec.getByRole('button', { name: 'Previous month' }).click();
  assert.equal(await row('Electricity'), '£54.00'); // what was really paid in November
  assert.equal(await row('Rent'), '£1,000.00');      // never ticked by hand, and still the old rent

  step = 'ISA balances with no payments listed';
  const plum = (id, type, value) => ({ id, name: 'Plum', provider: 'Plum', cty: 'uk', type, value, paid: 0, hist: [['2026-12-01', value]], contrib: [], isaXfer: [] });
  const isa = await open({ ...seed, holdings: [plum('c', 'cashisa', 390), plum('s', 'isa', 200)] }), it = id => isa.getByTestId(id);
  await isa.setViewportSize({ width: 320, height: 800 });
  await isa.goto(BASE);
  await isa.getByRole('tab', { name: 'Wealth' }).click();
  assert.match(await it('isa-left').textContent(), /^£20,000 left/);
  assert.ok(await isa.getByText(/Open an ISA to list what you paid in/).isVisible());
  assert.ok(await isa.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'Wealth scrolls sideways at 320px');
  await shot('isa-320', isa);
  await isa.getByRole('button', { name: /Edit Plum.*Cash ISA/ }).click();
  await it('isa-new-amt').fill('390');
  await it('isa-also-add').uncheck();
  await it('isa-add-pay').click();
  await it('isa-save').click();
  await isa.getByRole('dialog').waitFor({ state: 'detached' });
  assert.match(await it('isa-left').textContent(), /^£19,610 left/);
  assert.match(await isa.getByRole('button', { name: /Edit Plum.*Cash ISA/ }).textContent(), /£390/);

  // Moved to the UK this tax year: the balances can only have been paid in since, so they count
  const newcomer = await open({ ...seed, profile: { ...seed.profile, moved: '2026-07-26' }, holdings: [plum('c', 'cashisa', 390), plum('s', 'isa', 200)] });
  await newcomer.goto(BASE);
  await newcomer.getByRole('tab', { name: 'Wealth' }).click();
  assert.match(await newcomer.getByTestId('isa-left').textContent(), /^£19,410 left/);
  await newcomer.getByRole('button', { name: /Edit Plum.*Cash ISA/ }).click();
  assert.match(await newcomer.getByRole('dialog').textContent(), /This leaves £19,410 of your/);

  step = 'investments on the Spending page';
  // Logged, seen, found, changed and deleted there; never counted as spending, always taken off the balance
  const inv = await open(seed), iTab = n => inv.getByRole('tab', { name: n }).click(), iDlg = inv.getByRole('dialog'), row$ = t => inv.locator('.item-row', { hasText: t });
  const sum$ = async () => (await inv.locator('.summary').textContent()).replace(/\s+/g, ' '), bal = async () => { await iTab('Home'); const b = await inv.locator('.balance-gbp').textContent(); await iTab('Spending'); return b; };
  const items$ = () => inv.evaluate(() => JSON.parse(localStorage.getItem('setu-v1')).items);
  await inv.setViewportSize({ width: 320, height: 640 });
  await inv.goto(BASE);
  await iTab('Spending');
  await inv.getByRole('button', { name: 'Add spending' }).click();
  await iDlg.getByRole('button', { name: 'Investments' }).click();
  await iDlg.getByLabel('Amount in pounds').fill('200');
  await iDlg.getByLabel(/What for/).fill('Vanguard');
  await shot('invest-sheet-320', inv);
  await iDlg.getByRole('button', { name: 'Add', exact: true }).click();
  assert.match(await row$('Vanguard').textContent(), /Investments.*£200\.00/s);
  assert.match(await sum$(), /£510\.00.*£90.*of £600 budget.*£200\.00/);
  assert.equal(await inv.locator('.day-total').first().textContent(), '£4.00 · £200.00 invested'); // the coffee is still the day's spending
  assert.equal(await bal(), '£1,615');
  await shot('invest-list-320', inv);
  const chips = inv.getByRole('group', { name: 'Filter by category' });
  await chips.getByRole('button', { name: 'Investments' }).click();
  assert.equal(await inv.locator('.item-row').count(), 1);
  assert.equal(await inv.locator('.day-total').textContent(), '£200.00 invested');
  await chips.getByRole('button', { name: 'Groceries' }).click();
  assert.equal(await row$('Vanguard').count(), 0);
  await chips.getByRole('button', { name: 'All' }).click();
  await inv.getByLabel('Search spending').fill('investm');
  assert.equal(await inv.locator('.item-row').count(), 1);
  await row$('Vanguard').click();
  assert.equal(await iDlg.getByRole('button', { name: 'Investments' }).getAttribute('aria-pressed'), 'true');
  await iDlg.getByLabel('Amount in pounds').fill('150');
  await iDlg.getByRole('button', { name: 'Save changes' }).click();
  assert.deepEqual((await items$()).filter(x => x.cat === 'invest').map(x => [x.amt, x.note]), [[150, 'Vanguard']]);
  await inv.getByLabel('Search spending').fill('');
  // Moved to a spending category and back
  const move = async c => { await row$('Vanguard').click(); await iDlg.getByRole('button', { name: c }).click(); await iDlg.getByRole('button', { name: 'Save changes' }).click(); };
  await move('Shopping');
  assert.match(await sum$(), /£660\.00.*Over budget/);
  await move('Investments');
  assert.match(await sum$(), /£510\.00/);
  await row$('Vanguard').click();
  await iDlg.getByRole('button', { name: 'Delete' }).click();
  assert.deepEqual(await items$(), seed.items);
  assert.equal(await bal(), '£1,815');
  // Typed in the quick form, and budgets still list only spending
  await inv.getByRole('button', { name: 'Say it' }).click();
  await iDlg.getByLabel('What you spent').fill('£75 investments');
  assert.equal(await iDlg.getByLabel('Category').inputValue(), 'invest');
  await iDlg.getByRole('button', { name: 'Add', exact: true }).click();
  await iDlg.waitFor({ state: 'detached' });
  assert.equal((await items$()).at(-1).cat, 'invest');
  await inv.getByRole('button', { name: 'Budgets', exact: true }).click();
  await iDlg.getByLabel('Groceries').waitFor();
  assert.equal(await iDlg.getByText('Investments').count(), 0);
  await iDlg.getByRole('button', { name: 'Save', exact: false }).click();
  await iDlg.waitFor({ state: 'detached' });
  assert.deepEqual(await inv.evaluate(() => JSON.parse(localStorage.getItem('setu-v1')).cats.map(c => c.k)), ['groceries', 'transport', 'eating', 'shopping', 'other']);
  for (const w of [320, 390, 768, 1280, 1920]) {
    await inv.setViewportSize({ width: w, height: 800 });
    assert.ok(await inv.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `Spending scrolls sideways at ${w}px`);
    if (w === 1280) await shot('invest-1280', inv);
  }

  step = 'an investment on the Spending page updates its ISA';
  const lk = await open({ ...seed, holdings: [plum('c', 'cashisa', 390), plum('s', 'isa', 200)] }), kDlg = lk.getByRole('dialog'), kRow = t => lk.locator('.item-row', { hasText: t });
  const kTab = n => lk.getByRole('tab', { name: n }).click(), into = () => kDlg.getByLabel('Paid into');
  const isas = () => lk.evaluate(() => JSON.parse(localStorage.getItem('setu-v1')).holdings.map(h => [h.id, h.value, h.contrib.map(c => c[1])]));
  const shut = () => kDlg.waitFor({ state: 'detached' });
  await lk.setViewportSize({ width: 320, height: 640 });
  await lk.goto(BASE); await kTab('Spending');
  await lk.getByRole('button', { name: 'Add spending' }).click();
  await kDlg.getByLabel('Amount in pounds').fill('50');
  assert.equal(await into().count(), 0);   // only investments ask
  await kDlg.getByRole('button', { name: 'Investments' }).click();
  await kDlg.getByLabel(/What for/).fill('Vanguard');
  await kDlg.getByRole('button', { name: 'Add', exact: true }).click();
  await kDlg.getByText('Choose which ISA this went into').waitFor();   // two ISAs: never guessed
  assert.equal(await into().evaluate(e => e === document.activeElement), true);
  assert.deepEqual(await isas(), [['c', 390, []], ['s', 200, []]]);
  await into().selectOption({ label: 'Plum Stocks & Shares ISA' });
  await shot('isa-pick-320', lk);
  await kDlg.getByRole('button', { name: 'Add', exact: true }).click(); await shut();
  assert.deepEqual(await isas(), [['c', 390, []], ['s', 250, [50]]]);
  await lk.getByRole('button', { name: 'Undo' }).click();
  assert.deepEqual(await isas(), [['c', 390, []], ['s', 200, []]]);
  // Again, this time kept: the last choice isn't there after Undo, so it asks again
  await lk.getByRole('button', { name: 'Add spending' }).click();
  await kDlg.getByLabel('Amount in pounds').fill('50');
  await kDlg.getByLabel(/What for/).fill('Vanguard');
  await kDlg.getByRole('button', { name: 'Investments' }).click();
  await into().selectOption('s');
  await kDlg.getByRole('button', { name: 'Add', exact: true }).click(); await shut();
  await kTab('Wealth');
  assert.match(await lk.getByRole('button', { name: /Edit Plum.*Stocks/ }).textContent(), /£250/);
  assert.match(await lk.getByTestId('isa-left').textContent(), /^£19,950 left/);
  await kTab('Spending');
  await kRow('Vanguard').click();
  assert.equal(await into().inputValue(), 's');
  await kDlg.getByLabel('Amount in pounds').fill('80');
  await into().selectOption('c');
  await kDlg.getByRole('button', { name: 'Save changes' }).click(); await shut();
  assert.deepEqual(await isas(), [['c', 470, [80]], ['s', 200, []]]);
  await lk.getByRole('button', { name: 'Say it' }).click();
  await kDlg.getByLabel('What you spent').fill('£75 investments');
  assert.equal(await into().inputValue(), 'c');   // the one used last
  await kDlg.getByRole('button', { name: 'Add', exact: true }).click(); await shut();
  assert.deepEqual((await isas())[0], ['c', 545, [80, 75]]);
  await kRow('Vanguard').click();
  await kDlg.getByRole('button', { name: 'Delete' }).click(); await shut();
  assert.deepEqual((await isas())[0], ['c', 465, [75]]);
  // From Home too, and storage that is full changes nothing
  await kTab('Home');
  await lk.getByRole('button', { name: '+ Add spending' }).click();
  await kDlg.getByLabel('Amount in pounds').fill('10');
  await kDlg.getByRole('button', { name: 'Investments' }).click();
  const before = await lk.evaluate(() => { const v = localStorage.getItem('setu-v1'); Storage.prototype._set = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; return v; });
  await kDlg.getByRole('button', { name: 'Add', exact: true }).click();
  await kDlg.getByText(/Couldn’t save/).waitFor();
  assert.equal(await lk.evaluate(() => { Storage.prototype.setItem = Storage.prototype._set; return localStorage.getItem('setu-v1'); }), before);
  await kDlg.getByRole('button', { name: 'Add', exact: true }).click(); await shut();
  assert.deepEqual((await isas())[0], ['c', 475, [75, 10]]);
  await lk.setViewportSize({ width: 1280, height: 800 });
  await lk.getByRole('button', { name: '+ Add spending' }).click();
  await kDlg.getByRole('button', { name: 'Investments' }).click();
  await shot('isa-pick-1280', lk);

  step = 'a new month: last month is grey in the 7-day chart';
  // Pay day is today (19th): £36 on the 15th was last month, the £4 coffee is this month
  const nm = await open({ ...seed, profile: { ...seed.profile, payday: 19 } }, { colorScheme: 'dark' }), days = nm.locator('.week li:not(.line)');
  const css = (i, p, sel = '.col i') => days.nth(i).evaluate((e, [p, sel]) => getComputedStyle(sel ? e.querySelector(sel) : e, sel ? null : '::before')[p], [p, sel]);
  await nm.setViewportSize({ width: 320, height: 800 });
  await nm.goto(BASE);
  assert.match(await nm.locator('.week-head').textContent(), /Last 7 days \(grey: last month\).*£4 spent this month/);
  assert.equal(await nm.locator('.week li.old').count(), 6);
  assert.match(await days.nth(2).locator('.vh').textContent(), /^15 Dec.*£36\.00, last month$/);
  assert.equal(await css(2, 'backgroundColor'), 'rgb(91, 107, 130)'); // over the daily budget, and still grey
  assert.notEqual(await css(6, 'backgroundColor'), 'rgb(91, 107, 130)');
  assert.deepEqual([await css(6, 'content', ''), await css(5, 'content', '')], ['""', 'none']); // the divider, once
  const lineX = (await nm.locator('.week .line').boundingBox()).x, dayX = (await days.nth(6).boundingBox()).x;
  assert.ok(Math.abs(lineX - dayX) < 1, 'the budget line starts with the new month');
  assert.deepEqual(await nm.locator('.week .day').allTextContents(), ['S', 'M', 'T', 'W', 'T', 'F', 'S']);
  for (const w of [320, 390, 768, 1280, 1920]) {
    await nm.setViewportSize({ width: w, height: 800 });
    const off = await days.evaluateAll(ls => ls.map(l => { const mid = s => { const b = l.querySelector(s).getBoundingClientRect(); return b.x + b.width / 2; }; return Math.abs(mid('.col i') - mid('.day')); }));
    assert.ok(off.length === 7 && Math.max(...off) < 1, `bars are off their day letters at ${w}px: ${off}`);
    if (SHOTS) await nm.locator('.today').screenshot({ path: `${SHOTS}/newmonth-${w}.png` });
  }
  await nm.emulateMedia({ colorScheme: 'light' }); if (SHOTS) await nm.locator('.today').screenshot({ path: `${SHOTS}/newmonth-light.png` });
  await tab('Home'); // the first page is past midnight, on the 20th, with pay day on the 1st: nothing is grey
  assert.equal(await page.locator('.week li.old').count(), 0);
  assert.match(await page.locator('.week-head').textContent(), /^Last 7 days£\d+ spent$/);

  step = 'past months, flagged bills, empty device, widths, dark';
  await page.getByRole('button', { name: 'Previous month' }).click();
  assert.equal(await page.getByTestId('today-left').count(), 0);
  await page.getByRole('button', { name: 'Next month' }).click();
  const flagged = await open({ ...seed, profile: { ...seed.profile, payday: 25, ukItems: [{ id: 'x', name: 'Boiler', amt: 90, day: 3, every: 12, from: '' }] } }, { colorScheme: 'dark' });
  await flagged.goto(BASE);
  await shot('home-dark-390', flagged);
  for (const w of [320, 375, 768, 1280, 1920]) {
    await flagged.setViewportSize({ width: w, height: 900 });
    for (const t of ['Home', 'Bills', 'Spending', 'Settings']) {
      await flagged.getByRole('tab', { name: t }).click();
      const over = await flagged.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(over <= 0, `${t} scrolls sideways at ${w}px by ${over}px`);
      if (w === 1280) await shot(`${t.toLowerCase()}-dark-1280`, flagged);
    }
  }
  await flagged.getByRole('tab', { name: 'Bills' }).click();
  assert.match(await flagged.getByTestId('bills-no-month').textContent(), /Boiler: counted every month/);
  const empty = await open({ v: 1, profile: null, checks: {}, items: [], cats: null });
  await empty.goto(BASE);
  await empty.getByText('Already use Setu?').waitFor();
  assert.equal(await empty.getByTestId('today-left').count(), 0);
  assert.deepEqual(problems, []);
  console.log('smoke daily: PASS');
} catch (e) {
  console.error(`smoke daily: FAIL at step "${step}"\n`, e?.message ?? e, problems);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
