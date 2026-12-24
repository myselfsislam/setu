<script lang="ts">
  // LAZY chunk (ADR-006). One form per payload.form: bill, India payment, loan, UK debt, money in, budgets, export, start over.
  import { appState, fxRate, syncEnabled } from '$lib/store';
  import { today } from '$lib/clock';
  import { monthKey, periodRange, repriceTicks, shiftKey } from '$lib/daily';
  import { cats } from '$lib/categories';
  import { isScot, takeHome } from '$lib/finance';
  import { gbp, gbp2, mLabel, shortDate } from '$lib/format';
  import { deleteAll, download, savedText, saveFile } from '$lib/backup';
  import { LOAN_NAMES, loansOf } from '$lib/loans';
  import { billFrom, billsOf, creditsIn, earlyCarry, freeLoans, indiaOf, movedCarry, paidOnOk, removeBill, removeCredit, removeDebt, removeIndia, removeLoan,
           saveBill, saveBudgets, saveCredit, saveDebt, saveIndia, saveLoan, saveMonth, spendingCsv, uid, usualPayDay } from '$lib/moneyEdit';
  import Field from './Field.svelte';
  import type { AppState, Credit, SheetPayload, SheetResult, UKDebt, UKItem } from '$lib/types';

  let { payload, onClose }: { payload: SheetPayload; onClose: (r?: SheetResult) => void } = $props();
  // svelte-ignore state_referenced_locally
  const form = payload.form ?? 'bill', id = payload.id, s0 = $appState, p0 = s0.profile ?? {}, month = payload.month ?? monthKey(s0, $today);
  const str = (v: unknown) => (v ? String(v) : ''), num = (v: unknown) => parseFloat(String(v)) || 0;
  let err = $state('');
  /** Saves on top of the latest data. On failure the form stays open with what was typed. */
  function commit(fn: (s: AppState) => AppState, message: string | null): boolean {
    err = '';
    if (!appState.tryUpdate(s => repriceTicks(fn(s), s.profile, $today)).ok) { err = 'Couldn’t save: storage on this device is full or blocked. Nothing has changed.'; return false; }
    if (message !== null) onClose({ message });
    return true;
  }

  // Everything with a name, an amount and a day: bills, India payments, loans and debts
  const UK_TYPES: [UKDebt['type'], string][] = [['card', 'Credit card'], ['loan', 'Personal loan'], ['car', 'Car finance'], ['overdraft', 'Overdraft'], ['bnpl', 'Buy now, pay later'], ['student', 'Student loan'], ['other', 'Other']];
  const bill = form === 'bill' ? billsOf(p0).find(x => x.id === id) : undefined, inItem = form === 'india' ? indiaOf(p0).find(x => x.id === id) : undefined;
  const loan = form === 'loan' && id ? loansOf(p0)[id] : undefined, debt = form === 'debt' ? p0.ukDebts?.find(x => x?.id === id) : undefined;
  const free = form === 'loan' ? freeLoans(p0) : [];
  const was = bill ?? inItem ?? loan ?? debt;
  let where = $state<'loan' | 'debt'>(form === 'debt' ? 'debt' : 'loan');
  const isDebt = $derived(form === 'debt' || (form === 'loan' && where === 'debt'));
  let name = $state(was?.name ?? ''), day = $state(String(was?.day ?? (form === 'bill' || form === 'debt' ? 1 : 5)));
  let amt = $state(str(bill?.amt ?? inItem?.amt ?? loan?.emi ?? debt?.pay)), bal = $state(str(loan?.bal ?? debt?.bal)), rate = $state(str(debt?.rate));
  let src = $state(((inItem ?? loan)?.src === 'in' ? 'in' : 'uk') as 'uk' | 'in'), invest = $state(inItem?.kind === 'invest');
  let kind = $state(id ?? free[0] ?? ''), type = $state<UKDebt['type']>(debt?.type ?? 'card');

  // Quarterly and yearly bills: the calendar month they're next taken. Stored as the pay month that date falls in.
  const thisMonth = $today.slice(0, 7);
  let every = $state(String(bill?.every ?? 1)), next = $state('');
  // svelte-ignore state_referenced_locally
  if (bill?.from && +bill.every > 1) {
    next = periodDay(bill.from, +(bill.day ?? 1)).slice(0, 7);
    while (next < thisMonth) next = shiftKey(next, +bill.every);
  }
  // svelte-ignore state_referenced_locally
  const next0 = next;
  function periodDay(key: string, d: number) {
    const r = periodRange({ ...s0, months: {} }, key), at = `${r.start.slice(0, 7)}-${String(d).padStart(2, '0')}`;
    return at < r.start ? shiftKey(r.start.slice(0, 7), 1) : r.start;
  }

  const ready = $derived(form === 'bill' ? !!name.trim() && num(amt) > 0 && (every === '1' || !!next)
    : form === 'india' ? !!name.trim() && num(amt) > 0 : num(amt) + num(bal) > 0 && (isDebt || !!kind));
  function save() {
    if (!ready) return;
    const d = num(day), label = name.trim();
    if (form === 'bill') {
      const e = num(every) as UKItem['every'], moved = !bill || e !== +bill.every || d !== +(bill.day ?? 1) || next !== next0;
      commit(s => saveBill(s, { ...bill, id: bill?.id ?? uid(), name: label, amt: num(amt), day: d, every: e, from: moved ? billFrom(s, bill, e, d, next) : bill!.from }), 'Saved');
    } else if (form === 'india') commit(s => saveIndia(s, { id: inItem?.id ?? uid(), name: label, amt: num(amt), kind: invest ? 'invest' : 'cost', src, day: d }), 'Saved');
    else if (isDebt) commit(s => saveDebt(s, { id: debt?.id ?? uid(), type, name: label, bal: num(bal), pay: num(amt), day: d, rate: num(rate) }), 'Saved');
    else commit(s => saveLoan(s, kind, { name: label, bal: num(bal), emi: num(amt), src, day: d }), 'Saved');
  }
  function remove() {
    commit(s => (form === 'bill' ? removeBill(s, id!) : form === 'india' ? removeIndia(s, id!) : form === 'debt' ? removeDebt(s, id!) : removeLoan(s, id!)), 'Removed');
  }

  // Money in
  const m0 = s0.months?.[month], usual = usualPayDay(s0, month), est = p0.salary ? takeHome(p0.salary, p0.pension === '' || p0.pension == null ? 5 : num(p0.pension), isScot(p0)).month : 0;
  // "Got paid early?" opens the month that hasn't begun: saving starts it on the day the pay came.
  const early = form === 'income' && month > monthKey(s0, $today), prevStart = periodRange(s0, shiftKey(month, -1)).start;
  let salary = $state(str(m0?.salary)), carry = $state(str(m0?.carry)), paidOn = $state(early ? $today : m0?.paidOn && paidOnOk(s0, month, m0.paidOn) ? m0.paidOn : usual);
  const left = (s: AppState) => (early ? earlyCarry(s, month, paidOn, $fxRate, $today, est) : movedCarry(s, month, paidOn, $fxRate, $today));
  let filled = $state(str(m0?.carry));   // the saved amount or what Setu worked out, until the user types their own
  // svelte-ignore state_referenced_locally
  if (early) carry = filled = String(left(s0));
  function dateChanged() {
    err = '';
    if (filled && paidOnOk(s0, month, paidOn) && String(carry) === filled) carry = filled = String(left($appState));
  }
  const CREDITS = [['refund', 'Refund'], ['transfer', 'Transfer in'], ['bonus', 'Bonus'], ['cashback', 'Cashback'], ['gift', 'Gift'], ['other', 'Other']];
  const credits = $derived(creditsIn($appState, month));
  const blank = () => ({ id: '', type: 'refund', amt: '', note: '', date: $today, created: undefined as number | undefined });
  let c = $state(blank()), note = $state('');
  function saveSalary() {
    if (!early && !paidOnOk(s0, month, paidOn) && paidOnOk(s0, shiftKey(month, 1), paidOn)) { err = 'Is this your next pay, in early? Close this and choose “Got paid early?” on Home.'; return; }
    if (!paidOnOk(s0, month, paidOn)) { err = `Choose a date within 15 days of your usual pay day, ${shortDate(usual)}.`; return; }
    if (early && paidOn > $today) { err = 'Choose the day your pay arrived. It can’t be after today.'; return; }
    if (early && paidOn <= prevStart) { err = `Choose a date after ${shortDate(prevStart)}, when this month began.`; return; }
    if (early && !(num(salary) > 0 || est)) { err = 'Enter the salary you received.'; return; }
    commit(s => saveMonth(s, month, { salary, carry: filled && String(carry) === filled ? left(s) : carry, paidOn }), early ? `Saved. ${mLabel(month)} has started.` : 'Saved');
  }
  function addCredit() {
    if (!(num(c.amt) > 0)) { err = 'Enter an amount above £0.'; return; }
    const x: Credit = { ...c, id: c.id || uid(), amt: num(c.amt) };
    if (commit(s => saveCredit(s, x, $today), null)) { note = `${c.id ? 'Changed' : 'Added'}: ${gbp2(x.amt)} on ${shortDate(x.date)}`; c = blank(); }
  }
  function dropCredit() { if (commit(s => removeCredit(s, c.id), null)) { note = 'Removed'; c = blank(); } }

  // Budgets
  let B = $state(cats(s0).map(x => ({ k: x.k, label: x.label, budget: String(x.budget ?? 0) })));
  const total = $derived(B.reduce((t, x) => t + Math.max(0, num(x.budget)), 0));
  const saveB = () => commit(s => saveBudgets(s, B.map(x => ({ ...x, budget: num(x.budget) }))), 'Budgets saved');

  // Export and start over
  function exportCsv(key: string | null) {
    const labels = { invest: 'Investments', ...Object.fromEntries(cats(s0).map(x => [x.k, x.label])) };
    if (saveFile(`setu-spending-${key ?? 'all'}.csv`, spendingCsv($appState, key, labels, $fxRate), 'text/csv')) onClose({ message: 'File saved' });
    else err = 'Downloads aren’t available here.';
  }
  const synced = syncEnabled();
  function backup() { if (download($appState)) note = 'Backup file saved.'; else err = 'Downloads aren’t available here.'; }
</script>

{#snippet text(label: string, hint: string)}
  <div class="field set"><span class="field-label" aria-hidden="true">{label}</span><input aria-label={label} bind:value={name} type="text" placeholder={hint} maxlength="40" /></div>
{/snippet}
{#snippet paidFrom()}
  <div class="field set"><span class="field-label" aria-hidden="true">Paid from</span>
    <select aria-label="Paid from" bind:value={src}><option value="uk">Money I send from the UK</option><option value="in">My Indian account</option></select></div>
{/snippet}
{#snippet acts(label: string, go: () => void, off = false, danger = false)}
  {#if err}<p class="err" role="alert">{err}</p>{/if}
  <div class="sheet-actions">
    {#if was}<button type="button" class="btn btn-sm btn-danger-text" onclick={remove}>{form === 'bill' ? 'Delete' : 'Remove'}</button>{/if}
    <button type="button" class="btn btn-ghost btn-sm" onclick={() => onClose()}>Cancel</button>
    <button type="button" class="btn btn-primary" class:danger disabled={off} onclick={go}>{label}</button>
  </div>
{/snippet}

<div class="money">
{#if form === 'bill'}
  {@render text('Bill name', 'e.g. Council Tax, Netflix')}
  <Field label="Amount" bind:value={amt} />
  <div class="two">
    <Field label="Due on day" day=" " bind:value={day} />
    <div class="field set"><span class="field-label" aria-hidden="true">Frequency</span>
      <select aria-label="Frequency" bind:value={every}>
        <option value="1">Monthly</option><option value="3">Quarterly</option><option value="6">Every 6 months</option><option value="12">Annual</option>
      </select></div>
  </div>
  {#if every !== '1'}
  <div class="field set">
    <label class="field-label" for="bill-month">Next taken in</label>
    <select id="bill-month" bind:value={next}>
      <option value="" disabled>Choose a month</option>
      {#each Array.from({ length: 13 }, (_, i) => shiftKey(thisMonth, i)) as m}<option value={m}>{mLabel(m)}</option>{/each}
    </select>
    <span class="hint">Setu counts this bill only in the months it’s taken.</span>
  </div>
  {/if}
  {@render acts(bill ? 'Save' : 'Add', save, !ready)}

{:else if form === 'india'}
  {@render text('Payment name', 'e.g. Parents, Phone bill, SIP')}
  <Field label="Amount each month" sym="₹" bind:value={amt} />
  <div class="two">
    <Field label="Paid on day" day=" " bind:value={day} />
    <div class="field set"><span class="field-label" aria-hidden="true">Type</span>
      <select aria-label="Type" value={invest ? 'invest' : 'cost'} onchange={e => (invest = e.currentTarget.value === 'invest')}><option value="cost">Cost</option><option value="invest">Investment</option></select></div>
  </div>
  {@render paidFrom()}
  <p class="hint">Payments from your Indian account don’t come out of your UK balance.</p>
  {@render acts(inItem ? 'Save' : 'Add', save, !ready)}

{:else if form === 'loan' || form === 'debt'}
  {#if !was}
  <div class="seg" role="group" aria-label="Where is it?">
    <button type="button" aria-pressed={isDebt} onclick={() => (where = 'debt')}>In the UK (£)</button>
    <button type="button" aria-pressed={!isDebt} onclick={() => (where = 'loan')}>In India (₹)</button>
  </div>
  {/if}
  {#if isDebt}
  <div class="field set"><span class="field-label" aria-hidden="true">Type</span>
    <select aria-label="Type" bind:value={type}>{#each UK_TYPES as [k, l]}<option value={k}>{l}</option>{/each}</select></div>
  {:else if !loan}
    {#if free.length}
    <div class="field set"><span class="field-label" aria-hidden="true">Type</span>
      <select aria-label="Type" bind:value={kind}>{#each free as k}<option value={k}>{LOAN_NAMES[k]}</option>{/each}</select>
      <span class="hint">Setu keeps one of each type. If you have two of the same type, add them together.</span></div>
    {:else}<p class="hint">You have one of each type already. Change one of those instead.</p>{/if}
  {/if}
  {@render text('Name (optional)', isDebt ? 'e.g. Amex' : 'e.g. HDFC car loan')}
  <div class="two">
    <Field label="Still owed" sym={isDebt ? '£' : '₹'} bind:value={bal} />
    <Field label="Monthly payment" sym={isDebt ? '£' : '₹'} bind:value={amt} />
  </div>
  <div class="two">
    <Field label="Paid on day" day=" " bind:value={day} />
    {#if isDebt}<Field label="Interest % (optional)" sym="%" bind:value={rate} />{/if}
  </div>
  {#if isDebt}<p class="hint">Student loan taken from your pay? Leave the monthly payment at 0.</p>{:else}{@render paidFrom()}{/if}
  {@render acts(was ? 'Save' : 'Add', save, !ready)}

{:else if form === 'income'}
  {#if early}<p class="hint">{mLabel(month)} starts on the day your pay arrived. What you’ve entered for {mLabel(shiftKey(month, -1))} is kept.</p>{/if}
  <Field label="Salary you received" placeholder={est ? String(Math.round(est)) : '0'} bind:value={salary}>
    <span class="hint">{est ? `Leave empty to use your usual ${gbp(est)}.` : 'After tax, as it arrived in your bank.'}</span>
  </Field>
  <div class="two">
    <div class="field set"><span class="field-label" aria-hidden="true">Date it arrived</span><input aria-label="Date it arrived" type="date" max={early ? $today : undefined} bind:value={paidOn} onchange={dateChanged} /></div>
    <Field label="Left from last month" bind:value={carry} />
  </div>
  <p class="hint">{early ? 'Setu worked out what was left just before this pay. If your bank says something else, change it.' : 'If your pay came early or late, change the date: this month then starts on that day.'}</p>
  {@render acts('Save', saveSalary)}
  {#if !early}
  <h3>Other money in</h3>
  {#if credits.length}
  <ul>
    {#each credits as x (x.id)}
    <li><button type="button" aria-label={`Change ${x.note || 'money in'}, ${gbp2(+x.amt)}`} onclick={() => { c = { id: x.id, type: x.type ?? 'other', amt: String(x.amt), note: x.note ?? '', date: x.date, created: x.created }; note = ''; }}>
      <span>{x.note || CREDITS.find(t => t[0] === x.type)?.[1] || 'Money in'}<small>{shortDate(x.date)}</small></span><b>+{gbp2(+x.amt)}</b></button></li>
    {/each}
  </ul>
  {/if}
  <div class="two">
    <div class="field set"><span class="field-label" aria-hidden="true">Type of money in</span><select aria-label="Type of money in" bind:value={c.type}>{#each CREDITS as [k, l]}<option value={k}>{l}</option>{/each}</select></div>
    <Field label="Amount received" bind:value={c.amt} />
    <div class="field set"><span class="field-label" aria-hidden="true">Where from</span><input aria-label="Where from" type="text" maxlength="60" placeholder="Optional" bind:value={c.note} /></div>
    <div class="field set"><span class="field-label" aria-hidden="true">Date received</span><input aria-label="Date received" type="date" max={$today} bind:value={c.date} /></div>
  </div>
  <div class="row">
    {#if c.id}<button type="button" class="btn btn-sm btn-danger-text" onclick={dropCredit}>Remove</button>{/if}
    <button type="button" class="btn btn-tonal btn-sm" onclick={addCredit}>{c.id ? 'Save change' : 'Add money in'}</button>
    <span role="status" class="hint">{note}</span>
  </div>
  {/if}

{:else if form === 'budgets'}
  <p class="hint">What you plan to spend each month. The total becomes your monthly spending budget.</p>
  <div class="two">{#each B as x (x.k)}<Field label={x.label} bind:value={x.budget} />{/each}</div>
  <p class="total"><span>Total</span><b>{gbp(total)} a month</b></p>
  {@render acts('Save', saveB)}

{:else if form === 'export'}
  <p class="hint">Saves your spending as a CSV file, which opens in Excel, Numbers or Google Sheets.</p>
  <div class="row">
    <button type="button" class="btn btn-primary btn-sm" onclick={() => exportCsv(month)}>Only {mLabel(month)}</button>
    <button type="button" class="btn btn-tonal btn-sm" onclick={() => exportCsv(null)}>All my spending</button>
  </div>
  {#if err}<p class="err" role="alert">{err}</p>{/if}

{:else}
  <p>This deletes everything you’ve added to Setu on this device, including the copy kept after a restore. <b>You can’t undo it.</b></p>
  {#if synced}<p class="hint">It also signs you out of sync here. Your online copy stays, and signing in again brings it back.</p>{/if}
  <div class="row"><button type="button" class="btn btn-tonal btn-sm" onclick={backup}>Download a backup first</button><span role="status" class="hint">{note}</span></div>
  {@render acts('Delete everything', () => deleteAll(savedText()), false, true)}
{/if}
</div>

<style>
  .money { display: grid; gap: 14px; }
  .money > p { margin: 0; font-size: 14px; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 14px 12px; align-items: start; }
  @media (max-width: 360px) { .two { grid-template-columns: 1fr; } }
  .money .hint { font-size: 13px; color: var(--text-2); line-height: 1.5; }
  .err { color: var(--neg-ink); font-size: 13px; }
  .seg { display: flex; gap: 6px; }
  .seg button { flex: 1; min-height: 44px; padding: 9px; border: 1.5px solid var(--field-border); border-radius: var(--r-sm); font-size: 14px; font-weight: 500; }
  .seg button[aria-pressed='true'] { background: var(--indigo); border-color: var(--indigo); color: #fff; font-weight: 600; }
  .seg button:focus-visible, li button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  .sheet-actions, .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
  .sheet-actions .btn-danger-text { margin-right: auto; }
  .danger.danger { background: #B91C1C; color: #fff; }
  h3 { font-size: 16px; font-weight: 700; padding-top: 14px; border-top: 1px solid var(--rule); }
  ul { list-style: none; }
  li button { display: flex; justify-content: space-between; align-items: center; gap: 12px; width: 100%; min-height: 48px; padding: 8px 0; text-align: left; font-size: 15px; border-bottom: 1px solid var(--rule); }
  small { display: block; font-size: 13px; color: var(--text-2); }
  .total { display: flex; justify-content: space-between; }
</style>
