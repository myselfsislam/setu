<script lang="ts">
  import { appState, fxRate, viewMonth, activeTab } from '$lib/store';
  import { mKey, addMonths, billsFor, toggleBillPaid } from '$lib/finance';
  import { gbp, gbp2, inrCompact, mLabel } from '$lib/format';
  import type { Commitment } from '$lib/finance';

  $: vm = $viewMonth ?? mKey($appState);
  $: isCurrentMonth = vm === mKey($appState);

  function prevMonth() { viewMonth.set(addMonths(vm, -1)); }
  function nextMonth() {
    const next = addMonths(vm, 1);
    if (next <= mKey($appState)) viewMonth.set(next === mKey($appState) ? null : next);
  }

  $: bills = billsFor($appState, vm, $fxRate);
  $: ukBills   = bills.filter(b => b.grp === 'uk');
  $: inBills   = bills.filter(b => b.grp === 'in');

  $: totalGBP   = bills.reduce((s, b) => s + b.amtGBP, 0);
  $: paidGBP    = bills.filter(b => b.paid).reduce((s, b) => s + b.amtGBP, 0);
  $: pendingGBP = totalGBP - paidGBP;
  $: allPaid    = bills.length > 0 && bills.every(b => b.paid);

  function toggle(b: Commitment) {
    appState.update(s => toggleBillPaid(s, vm, b.key, b.paid, b.amt));
  }

  function dueLabel(due: string): string {
    const today = new Date().toISOString().slice(0, 10);
    if (due === today) return 'Due today';
    if (due < today) return 'Was due ' + new Date(due + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    return 'Due ' + new Date(due + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }

  function everyLabel(every: number): string {
    return every === 3 ? 'quarterly' : every === 6 ? 'every 6 months' : every === 12 ? 'annual' : '';
  }
</script>

<main class="bills">

  <!-- Month bar -->
  <div class="month-bar">
    <button class="month-btn" on:click={prevMonth} aria-label="Previous month">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"
           stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
    </button>
    <span class="month-label">{mLabel(vm)}</span>
    <button class="month-btn" on:click={nextMonth} disabled={isCurrentMonth}
            aria-label="Next month">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"
           stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>
    </button>
  </div>

  <!-- Summary header -->
  <div class="summary-bar">
    {#if bills.length === 0}
      <p class="no-bills">No bills set up yet. <button class="lnk" on:click={() => activeTab.set('settings')}>Add them in Settings →</button></p>
    {:else if allPaid}
      <div class="all-paid">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"
             stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/>
          <path d="M9 12l2 2 4-4"/>
        </svg>
        All bills paid
      </div>
    {:else}
      <div class="sum-row">
        <div class="sum-block">
          <div class="sum-label">Total</div>
          <div class="sum-val">{gbp2(totalGBP)}</div>
          <div class="sum-sub">{inrCompact(totalGBP * $fxRate)}</div>
        </div>
        <div class="sum-divider"></div>
        <div class="sum-block">
          <div class="sum-label">Paid</div>
          <div class="sum-val paid">{gbp2(paidGBP)}</div>
          <div class="sum-sub">{inrCompact(paidGBP * $fxRate)}</div>
        </div>
        <div class="sum-divider"></div>
        <div class="sum-block">
          <div class="sum-label">Pending</div>
          <div class="sum-val pending">{gbp2(pendingGBP)}</div>
          <div class="sum-sub">{bills.filter(b => !b.paid).length} bill{bills.filter(b => !b.paid).length !== 1 ? 's' : ''}</div>
        </div>
      </div>
    {/if}
  </div>

  <!-- UK Bills section -->
  {#if ukBills.length > 0}
  <div class="section">
    <div class="section-header">
      <span class="section-title">UK commitments</span>
      <span class="section-sub">{gbp2(ukBills.reduce((s,b) => s+b.amtGBP, 0))}/mo</span>
    </div>
    <div class="bill-list">
      {#each ukBills as b}
      <div class="bill-row" class:paid={b.paid}>
        <div class="bill-info">
          <span class="bill-name">{b.name}</span>
          <span class="bill-meta">
            {dueLabel(b.due)}
            {#if b.every > 1}<span class="freq-tag">{everyLabel(b.every)}</span>{/if}
          </span>
        </div>
        <div class="bill-right">
          <div class="bill-amt">
            <b>{gbp2(b.amtGBP)}</b>
            <small>{inrCompact(b.amtGBP * $fxRate)}</small>
          </div>
          <button
            class="toggle-btn"
            class:is-paid={b.paid}
            on:click={() => toggle(b)}
            aria-label="{b.paid ? 'Mark as unpaid' : 'Mark as paid'}: {b.name}"
            aria-pressed={b.paid}
          >
            {#if b.paid}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"
                 stroke-linecap="round" stroke-linejoin="round">
              <path d="M5 13l4 4L19 7"/>
            </svg>
            {:else}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
                 stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="9"/>
            </svg>
            {/if}
          </button>
        </div>
      </div>
      {/each}
    </div>
  </div>
  {/if}

  <!-- India section -->
  {#if inBills.length > 0}
  <div class="section">
    <div class="section-header">
      <span class="section-title">India expenses</span>
      <span class="section-sub">{inrCompact(inBills.reduce((s,b) => s + (b.cur==='inr'?b.amt:b.amtGBP*$fxRate), 0))}/mo</span>
    </div>
    <div class="bill-list">
      {#each inBills as b}
      <div class="bill-row in" class:paid={b.paid}>
        <div class="bill-info">
          <span class="bill-name">{b.name}</span>
          <span class="bill-meta">
            {dueLabel(b.due)}
          </span>
        </div>
        <div class="bill-right">
          <div class="bill-amt">
            {#if b.cur === 'inr'}
            <b>₹{(+b.amt).toLocaleString('en-IN')}</b>
            <small>{gbp2(b.amtGBP)}</small>
            {:else}
            <b>{gbp2(b.amtGBP)}</b>
            <small>{inrCompact(b.amtGBP * $fxRate)}</small>
            {/if}
          </div>
          <button
            class="toggle-btn"
            class:is-paid={b.paid}
            on:click={() => toggle(b)}
            aria-label="{b.paid ? 'Mark as unpaid' : 'Mark as paid'}: {b.name}"
            aria-pressed={b.paid}
          >
            {#if b.paid}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"
                 stroke-linecap="round" stroke-linejoin="round">
              <path d="M5 13l4 4L19 7"/>
            </svg>
            {:else}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
                 stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="9"/>
            </svg>
            {/if}
          </button>
        </div>
      </div>
      {/each}
    </div>
  </div>
  {/if}

  <!-- Footer note -->
  {#if bills.length > 0}
  <p class="footer-note">
    Tap a bill to toggle paid / unpaid. <button class="lnk" on:click={() => activeTab.set('settings')}>Edit bills in Settings →</button>
  </p>
  {/if}

  <!-- Spacer for bottom nav -->
  <div style="height: calc(var(--nav-h) + var(--safe-b) + 24px)"></div>
</main>

<style>
  .bills {
    flex: 1;
    max-width: 560px;
    margin: 0 auto;
    width: 100%;
  }

  /* Month bar */
  .month-bar {
    display: flex; align-items: center; justify-content: space-between;
    padding: 12px 16px 8px;
  }
  .month-label { font-size: 14px; font-weight: 600; color: var(--soft); }
  .month-btn {
    width: 32px; height: 32px; border-radius: 50%;
    display: grid; place-items: center; color: var(--soft);
    transition: background .12s;
  }
  .month-btn:hover { background: var(--rule); }
  .month-btn:disabled { opacity: .3; pointer-events: none; }
  .month-btn svg { width: 18px; height: 18px; }

  /* Summary bar */
  .summary-bar {
    margin: 0 12px 12px;
    background: var(--card);
    border-radius: var(--r-lg);
    padding: 18px;
    box-shadow: var(--shadow-sm);
  }

  .no-bills { font-size: 14px; color: var(--soft); margin: 0; }
  .no-bills a { color: var(--indigo); font-weight: 600; }
  .lnk { color: var(--indigo); font-weight: 600; padding: 0; font-size: inherit; }

  .all-paid {
    display: flex; align-items: center; gap: 10px;
    color: var(--mint); font-weight: 700; font-size: 16px;
  }
  .all-paid svg { width: 24px; height: 24px; stroke: var(--mint); }

  .sum-row { display: flex; }
  .sum-block { flex: 1; }
  .sum-divider { width: 1px; background: var(--rule); margin: 0 14px; }
  .sum-label { font-size: 11px; font-weight: 600; color: var(--soft); text-transform: uppercase; letter-spacing: .05em; margin-bottom: 3px; }
  .sum-val   { font-size: 20px; font-weight: 800; color: var(--ink); line-height: 1.1; }
  .sum-val.paid    { color: var(--mint); }
  .sum-val.pending { color: var(--marigold); }
  .sum-sub   { font-size: 12px; color: var(--faint); margin-top: 2px; }

  /* Section */
  .section { margin: 0 12px 16px; }

  .section-header {
    display: flex; justify-content: space-between; align-items: center;
    padding: 10px 4px 8px;
  }
  .section-title { font-size: 12px; font-weight: 700; color: var(--soft); text-transform: uppercase; letter-spacing: .05em; }
  .section-sub   { font-size: 13px; font-weight: 600; color: var(--faint); }

  .bill-list { display: flex; flex-direction: column; gap: 6px; }

  /* Bill row */
  .bill-row {
    display: flex; align-items: center; gap: 12px;
    background: var(--card);
    border-radius: var(--r-md);
    padding: 14px 16px;
    box-shadow: var(--shadow-sm);
    transition: opacity .15s;
  }
  .bill-row.paid { opacity: .6; }

  .bill-info { flex: 1; min-width: 0; }
  .bill-name { display: block; font-size: 15px; font-weight: 500; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .bill-meta { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--faint); margin-top: 3px; }

  .freq-tag {
    background: var(--rule); color: var(--soft);
    padding: 1px 6px; border-radius: 4px; font-size: 11px; font-weight: 500;
  }

  .bill-right { display: flex; align-items: center; gap: 12px; flex-shrink: 0; }

  .bill-amt { display: flex; flex-direction: column; align-items: flex-end; }
  .bill-amt b { font-size: 15px; font-weight: 700; color: var(--ink); }
  .bill-amt small { font-size: 11px; color: var(--faint); }

  /* Toggle button */
  .toggle-btn {
    width: 36px; height: 36px; border-radius: 50%;
    display: grid; place-items: center;
    border: 2px solid var(--rule);
    color: var(--faint);
    transition: all .15s;
    flex-shrink: 0;
    cursor: pointer;
  }
  .toggle-btn svg { width: 18px; height: 18px; }
  .toggle-btn:hover { border-color: var(--mint); color: var(--mint); }
  .toggle-btn.is-paid {
    background: var(--mint); border-color: var(--mint); color: #fff;
  }

  .footer-note {
    text-align: center; font-size: 13px; color: var(--faint);
    padding: 0 24px 8px; line-height: 1.6;
  }
  .footer-note a { color: var(--indigo); }
</style>
