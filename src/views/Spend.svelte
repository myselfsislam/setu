<script lang="ts">
  import { appState, fxRate, viewMonth } from '$lib/store';
  import { mKey, addMonths } from '$lib/finance';
  import { gbp, gbp2, inrCompact, mLabel, shortDate } from '$lib/format';
  import { cats, catColor, catIcon, isInv } from '$lib/categories';
  import AddSpendSheet from '../components/AddSpendSheet.svelte';
  import type { SpendItem } from '$lib/types';

  // ---- Month ----
  $: vm = $viewMonth ?? mKey($appState);
  $: isCurrentMonth = vm === mKey($appState);

  function prevMonth() { viewMonth.set(addMonths(vm, -1)); }
  function nextMonth() {
    const next = addMonths(vm, 1);
    if (next <= mKey($appState)) viewMonth.set(next === mKey($appState) ? null : next);
  }

  // ---- Items for this month ----
  $: startDay = $appState.profile?.startDate ?? $appState.startDate;

  function pKey(date: string): string {
    // port of pKey(date) from legacy — pay-day aware month key
    const pd = $appState.profile?.payday ?? 1;
    if (pd <= 1) return date.slice(0, 7);
    const d = new Date(date + 'T12:00');
    if (d.getDate() >= pd) return date.slice(0, 7);
    const prev = new Date(d.getFullYear(), d.getMonth() - 1, 1);
    return prev.toISOString().slice(0, 7);
  }

  $: allMonthItems = $appState.items.filter(x => pKey(x.date) === vm);
  $: spendItems = allMonthItems.filter(x => !isInv(x));
  $: investItems = allMonthItems.filter(x => isInv(x));

  // ---- Budget totals ----
  $: allCats = cats($appState);
  $: totalBudget = allCats.reduce((s, c) => s + c.budget, 0);
  $: totalSpent  = spendItems.reduce((s, x) => s + x.amt, 0);
  $: totalInvest = investItems.reduce((s, x) => s + x.amt, 0);
  $: budgetLeft  = totalBudget - totalSpent;
  $: overBudget  = budgetLeft < 0;

  // ---- Filter / search ----
  let filterCat = '';
  let searchQ   = '';

  $: filteredItems = spendItems.filter(x => {
    if (filterCat && x.cat !== filterCat) return false;
    if (searchQ) {
      const q = searchQ.toLowerCase();
      const c = allCats.find(c => c.k === x.cat);
      return (x.note ?? '').toLowerCase().includes(q)
          || (c?.label ?? '').toLowerCase().includes(q)
          || String(x.amt).includes(q);
    }
    return true;
  });

  // ---- Sort: newest first, then by created ----
  $: sortedItems = [...filteredItems].sort((a, b) =>
    a.date < b.date ? 1 : a.date > b.date ? -1 : (b.created ?? 0) - (a.created ?? 0)
  );

  // ---- Group by date ----
  $: grouped = (() => {
    const map = new Map<string, SpendItem[]>();
    sortedItems.forEach(x => {
      const g = map.get(x.date) ?? [];
      g.push(x);
      map.set(x.date, g);
    });
    return [...map.entries()].map(([date, items]) => ({
      date,
      items,
      dayTotal: items.reduce((s, x) => s + x.amt, 0),
    }));
  })();

  // ---- Add / edit sheet ----
  let sheetOpen = false;
  let editingItem: SpendItem | null = null;
  let lastAdded: SpendItem | null = null;
  let undoTimer: ReturnType<typeof setTimeout> | null = null;

  function openAdd() {
    editingItem = null;
    sheetOpen = true;
  }

  function openEdit(item: SpendItem) {
    editingItem = item;
    sheetOpen = true;
  }

  function handleSaved(e: CustomEvent<SpendItem>) {
    if (!editingItem) {
      lastAdded = e.detail;
      if (undoTimer) clearTimeout(undoTimer);
      undoTimer = setTimeout(() => { lastAdded = null; }, 6000);
    }
  }

  function handleDeleted() {
    lastAdded = null;
  }

  function undo() {
    if (!lastAdded) return;
    const id = lastAdded.id;
    appState.update(s => ({ ...s, items: s.items.filter(x => x.id !== id) }));
    lastAdded = null;
    if (undoTimer) clearTimeout(undoTimer);
  }

  // ---- Date label ----
  function dayLabel(d: string): string {
    const today = new Date().toISOString().slice(0, 10);
    if (d === today) return 'Today';
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    if (d === yesterday) return 'Yesterday';
    return new Date(d + 'T12:00').toLocaleDateString('en-GB', {
      weekday: 'short', day: 'numeric', month: 'short',
    });
  }

  // ---- Budget bar ----
  $: spentPct  = Math.min(100, totalBudget > 0 ? (totalSpent  / totalBudget) * 100 : 0);
  $: investPct = Math.min(100 - spentPct, totalBudget > 0 ? (totalInvest / totalBudget) * 100 : 0);
</script>

<main class="spend">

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

  <!-- Summary card -->
  <div class="summary card">
    <div class="sum-row">
      <div class="sum-block">
        <div class="sum-label">Spent</div>
        <div class="sum-val" class:over={overBudget}>{gbp2(totalSpent)}</div>
        <div class="sum-sub">{inrCompact(totalSpent * $fxRate)}</div>
      </div>
      <div class="sum-divider"></div>
      <div class="sum-block">
        <div class="sum-label">{overBudget ? 'Over budget' : 'Left'}</div>
        <div class="sum-val" class:over={overBudget}>
          {overBudget ? gbp(-budgetLeft) : gbp(budgetLeft)}
        </div>
        <div class="sum-sub">of {gbp(totalBudget)} budget</div>
      </div>
      {#if totalInvest > 0}
      <div class="sum-divider"></div>
      <div class="sum-block">
        <div class="sum-label">Invested</div>
        <div class="sum-val invest">{gbp2(totalInvest)}</div>
        <div class="sum-sub">not spending</div>
      </div>
      {/if}
    </div>

    <!-- Budget bar -->
    <div class="bbar" aria-label="Budget usage">
      <div class="bbar-spent" style="width:{spentPct}%" class:over={overBudget}></div>
      <div class="bbar-invest" style="width:{investPct}%"></div>
    </div>
  </div>

  <!-- Category filter chips -->
  <div class="filter-row" role="group" aria-label="Filter by category">
    <button
      class="fchip"
      class:active={filterCat === ''}
      on:click={() => filterCat = ''}
    >All</button>
    {#each allCats as c}
    <button
      class="fchip"
      class:active={filterCat === c.k}
      style="--cc:{c.color}"
      on:click={() => filterCat = filterCat === c.k ? '' : c.k}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">{@html c.icon}</svg>
      {c.label}
    </button>
    {/each}
  </div>

  <!-- Search -->
  <div class="search-wrap">
    <svg class="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
         stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7"/><path d="M21 21l-4.4-4.4"/>
    </svg>
    <input
      bind:value={searchQ}
      type="search"
      placeholder="Search…"
      class="search-input"
      aria-label="Search spending"
    />
    {#if searchQ}
    <button class="search-clear" on:click={() => searchQ = ''} aria-label="Clear search">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
           stroke-linecap="round" stroke-linejoin="round">
        <path d="M18 6L6 18M6 6l12 12"/>
      </svg>
    </button>
    {/if}
  </div>

  <!-- Undo banner -->
  {#if lastAdded}
  <div class="undo-bar">
    <span>Added {lastAdded.note ?? allCats.find(c => c.k === lastAdded!.cat)?.label ?? 'item'} {gbp2(lastAdded.amt)}</span>
    <button class="undo-btn" on:click={undo}>Undo</button>
  </div>
  {/if}

  <!-- Log list -->
  {#if grouped.length === 0}
  <div class="empty">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"
         stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M5 8h14l-1 12H6z"/><path d="M9 8a3 3 0 0 1 6 0"/>
    </svg>
    <p>{searchQ || filterCat ? 'No items match your filter' : 'Nothing logged in ' + mLabel(vm) + ' yet'}</p>
    {#if !searchQ && !filterCat && isCurrentMonth}
    <button class="btn btn-primary btn-sm" on:click={openAdd}>Log your first spend</button>
    {/if}
  </div>
  {:else}
  <div class="log">
    {#each grouped as group}
    <div class="day-group">
      <div class="day-header">
        <span class="day-label">{dayLabel(group.date)}</span>
        <span class="day-total">{gbp2(group.dayTotal)}</span>
      </div>
      {#each group.items as item}
      {@const c = allCats.find(x => x.k === item.cat)}
      <button
        class="item-row"
        on:click={() => openEdit(item)}
        aria-label="{item.note ?? c?.label ?? 'Item'} {gbp2(item.amt)}"
      >
        <span class="item-av" style="--cc:{catColor(item.cat)}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
               stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            {@html catIcon(item.cat)}
          </svg>
        </span>
        <span class="item-info">
          <span class="item-note">{item.note || c?.label || 'Spending'}</span>
          {#if item.note && c}
          <span class="item-cat">{c.label}</span>
          {/if}
        </span>
        <span class="item-amt">
          <b>{gbp2(item.amt)}</b>
          <small>{inrCompact(item.amt * $fxRate)}</small>
        </span>
      </button>
      {/each}
    </div>
    {/each}
  </div>
  {/if}

  <!-- Spacer for FAB + nav -->
  <div style="height: calc(var(--nav-h) + var(--safe-b) + 80px)"></div>

  <!-- FAB -->
  <button class="fab" on:click={openAdd} aria-label="Add spending">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"
         stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 5v14M5 12h14"/>
    </svg>
  </button>

</main>

{#if sheetOpen}
<AddSpendSheet
  editItem={editingItem}
  on:close={() => sheetOpen = false}
  on:saved={handleSaved}
  on:deleted={handleDeleted}
/>
{/if}

<style>
  .spend {
    flex: 1;
    max-width: 560px;
    margin: 0 auto;
    width: 100%;
    padding-bottom: 0;
  }

  /* Month bar — shared pattern with Home */
  .month-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 16px 8px;
  }
  .month-label { font-size: 14px; font-weight: 600; color: var(--soft); }
  .month-btn {
    width: 32px; height: 32px; border-radius: 50%;
    display: grid; place-items: center; color: var(--soft);
    transition: background .12s;
  }
  .month-btn:hover  { background: var(--rule); }
  .month-btn:disabled { opacity: .3; pointer-events: none; }
  .month-btn svg { width: 18px; height: 18px; }

  /* Summary card */
  .summary {
    margin: 0 12px 12px;
    padding: 18px 18px 14px;
    box-shadow: var(--shadow-sm);
  }

  .sum-row {
    display: flex;
    gap: 0;
    margin-bottom: 14px;
  }

  .sum-block { flex: 1; }
  .sum-divider { width: 1px; background: var(--rule); margin: 0 14px; }

  .sum-label { font-size: 11px; font-weight: 600; color: var(--soft); text-transform: uppercase; letter-spacing: .05em; margin-bottom: 3px; }
  .sum-val   { font-size: 20px; font-weight: 800; color: var(--ink); line-height: 1.1; }
  .sum-val.over   { color: #EF4444; }
  .sum-val.invest { color: var(--mint); }
  .sum-sub   { font-size: 12px; color: var(--faint); margin-top: 2px; }

  /* Budget bar */
  .bbar {
    height: 5px;
    border-radius: 3px;
    background: var(--rule);
    overflow: hidden;
    display: flex;
  }
  .bbar-spent  { background: var(--indigo); border-radius: 3px 0 0 3px; transition: width .4s; min-width: 2px; }
  .bbar-spent.over { background: #EF4444; }
  .bbar-invest { background: var(--mint); transition: width .4s; min-width: 2px; }

  /* Category filter chips */
  .filter-row {
    display: flex;
    gap: 8px;
    padding: 0 12px 10px;
    overflow-x: auto;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
  }
  .filter-row::-webkit-scrollbar { display: none; }

  .fchip {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 6px 12px;
    border-radius: 20px;
    font-size: 13px;
    font-weight: 500;
    background: var(--bg);
    color: var(--soft);
    border: 1.5px solid var(--rule);
    white-space: nowrap;
    flex-shrink: 0;
    transition: all .1s;
    cursor: pointer;
  }
  .fchip svg {
    width: 14px; height: 14px;
    stroke: currentColor; fill: none;
    stroke-width: 2; stroke-linecap: round; stroke-linejoin: round;
  }
  .fchip.active {
    background: var(--cc, var(--indigo));
    color: #fff;
    border-color: transparent;
  }
  .fchip.active svg { stroke: #fff; }
  .fchip:first-child.active { background: var(--indigo); }

  /* Search */
  .search-wrap {
    position: relative;
    margin: 0 12px 10px;
  }
  .search-icon {
    position: absolute; left: 12px; top: 50%; transform: translateY(-50%);
    width: 16px; height: 16px; color: var(--faint);
    pointer-events: none;
  }
  .search-input {
    width: 100%;
    padding: 10px 36px 10px 36px;
    border-radius: var(--r-md);
    background: var(--card);
    border: 1.5px solid var(--rule);
    font-size: 14px;
    color: var(--ink);
    outline: none;
    transition: border-color .15s;
    box-sizing: border-box;
  }
  .search-input:focus { border-color: var(--indigo); }
  .search-clear {
    position: absolute; right: 10px; top: 50%; transform: translateY(-50%);
    width: 22px; height: 22px; color: var(--faint); cursor: pointer;
    display: grid; place-items: center;
  }
  .search-clear svg { width: 14px; height: 14px; }

  /* Undo */
  .undo-bar {
    display: flex; align-items: center; justify-content: space-between;
    margin: 0 12px 10px;
    background: var(--ink); color: #fff;
    border-radius: var(--r-md);
    padding: 11px 16px;
    font-size: 14px;
    animation: slide-in .18s ease;
  }
  @keyframes slide-in {
    from { opacity: 0; transform: translateY(-6px); }
    to   { opacity: 1; transform: translateY(0); }
  }
  .undo-btn {
    color: var(--t-indigo); font-weight: 700; font-size: 14px;
    background: none; border: none; cursor: pointer; padding: 0;
  }

  /* Empty state */
  .empty {
    display: flex; flex-direction: column; align-items: center;
    padding: 48px 24px; gap: 12px; text-align: center; color: var(--soft);
  }
  .empty svg { width: 48px; height: 48px; color: var(--faint); }
  .empty p { font-size: 15px; }

  /* Log */
  .log { padding: 0 12px; }

  .day-group { margin-bottom: 4px; }

  .day-header {
    display: flex; justify-content: space-between; align-items: center;
    padding: 10px 4px 6px;
  }
  .day-label { font-size: 12px; font-weight: 700; color: var(--soft); text-transform: uppercase; letter-spacing: .05em; }
  .day-total { font-size: 13px; font-weight: 600; color: var(--faint); }

  /* Item row */
  .item-row {
    display: flex; align-items: center; gap: 12px;
    background: var(--card);
    border-radius: var(--r-md);
    padding: 12px 14px;
    margin-bottom: 6px;
    box-shadow: var(--shadow-sm);
    width: 100%; text-align: left;
    cursor: pointer;
    transition: transform .1s, box-shadow .1s;
    -webkit-tap-highlight-color: transparent;
  }
  .item-row:active { transform: scale(.98); }

  .item-av {
    width: 40px; height: 40px; border-radius: 12px;
    background: var(--cc);
    display: grid; place-items: center;
    flex-shrink: 0;
  }
  .item-av svg {
    width: 20px; height: 20px; stroke: #fff; fill: none;
    stroke-width: 2; stroke-linecap: round; stroke-linejoin: round;
  }

  .item-info { flex: 1; min-width: 0; }
  .item-note {
    display: block; font-size: 15px; font-weight: 500; color: var(--ink);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .item-cat { display: block; font-size: 12px; color: var(--faint); margin-top: 2px; }

  .item-amt {
    display: flex; flex-direction: column; align-items: flex-end; flex-shrink: 0;
  }
  .item-amt b { font-size: 15px; font-weight: 700; color: var(--ink); }
  .item-amt small { font-size: 11px; color: var(--faint); }

  /* FAB */
  .fab {
    position: fixed;
    right: 20px;
    bottom: calc(var(--nav-h) + var(--safe-b) + 16px);
    width: 56px; height: 56px;
    border-radius: 50%;
    background: var(--indigo);
    color: #fff;
    box-shadow: 0 4px 16px rgba(67,56,202,.45);
    display: grid; place-items: center;
    z-index: 50;
    transition: transform .12s, box-shadow .12s;
    cursor: pointer;
  }
  .fab:hover  { transform: scale(1.06); }
  .fab:active { transform: scale(.96); }
  .fab svg { width: 24px; height: 24px; }
</style>
