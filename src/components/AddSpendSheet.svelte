<script lang="ts">
  import { createEventDispatcher, onMount } from 'svelte';
  import { appState, viewMonth } from '$lib/store';
  import { mKey } from '$lib/finance';
  import { bottomSheet } from '$lib/actions/bottomSheet';
  import { cats, catColor, catIcon } from '$lib/categories';
  import type { SpendItem } from '$lib/types';

  export let editItem: SpendItem | null = null;

  const dispatch = createEventDispatcher<{
    close: void;
    saved: SpendItem;
    deleted: string; // item id
  }>();

  $: allCats = cats($appState);
  $: vm = $viewMonth ?? mKey($appState);

  let amt = '';
  let note = '';
  let selectedCat = 'other';
  let dateStr = '';
  let amtEl: HTMLInputElement;

  $: today = new Date().toISOString().slice(0, 10);

  onMount(() => {
    if (editItem) {
      amt      = String(editItem.amt);
      note     = editItem.note ?? '';
      selectedCat = editItem.cat;
      dateStr  = editItem.date;
    } else {
      amt = '';
      note = '';
      selectedCat = 'other';
      dateStr = today;
    }
    setTimeout(() => amtEl?.focus(), 80);
  });

  function uid(): string {
    return 'x' + Math.random().toString(36).slice(2, 9);
  }

  function handleSave() {
    const a = parseFloat(amt);
    if (!(a > 0)) { amtEl?.focus(); return; }

    const dt = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : today;
    const item: SpendItem = {
      id:      editItem?.id ?? uid(),
      date:    dt,
      cat:     selectedCat,
      amt:     Math.round(a * 100) / 100,
      note:    note.trim() || undefined,
      created: editItem?.created ?? Date.now(),
    };

    appState.update(s => {
      if (editItem) {
        return { ...s, items: s.items.map(x => x.id === item.id ? item : x) };
      } else {
        return { ...s, items: [...s.items, item] };
      }
    });

    dispatch('saved', item);
    dispatch('close');
  }

  function handleDelete() {
    if (!editItem) return;
    appState.update(s => ({ ...s, items: s.items.filter(x => x.id !== editItem!.id) }));
    dispatch('deleted', editItem.id);
    dispatch('close');
  }

  function handleBackdrop(e: MouseEvent) {
    if ((e.target as HTMLElement).classList.contains('sheet-backdrop')) {
      dispatch('close');
    }
  }

  // Min date: 1 year back
  $: minDate = new Date(Date.now() - 366 * 86400000).toISOString().slice(0, 10);
</script>

<!-- Backdrop -->
<div class="sheet-backdrop" use:bottomSheet={() => dispatch('close')} on:click={handleBackdrop} role="presentation">
  <div class="sheet" role="dialog" aria-modal="true"
       aria-label={editItem ? 'Edit spending item' : 'Add spending'}>

    <div class="sheet-handle"></div>

    <h2 class="sheet-title">{editItem ? 'Edit entry' : 'Log spending'}</h2>

    <!-- Amount — big and prominent -->
    <div class="amt-wrap">
      <span class="amt-prefix">£</span>
      <input
        bind:this={amtEl}
        bind:value={amt}
        type="number"
        inputmode="decimal"
        step="any"
        min="0"
        placeholder="0.00"
        class="amt-input"
        aria-label="Amount in pounds"
        on:keydown={e => e.key === 'Enter' && handleSave()}
      />
    </div>

    <!-- Note -->
    <label class="field">
      <span>What for? <span class="opt">(optional)</span></span>
      <input
        bind:value={note}
        type="text"
        placeholder="e.g. Tesco, Uber, Lunch"
        maxlength="60"
        on:keydown={e => e.key === 'Enter' && handleSave()}
      />
    </label>

    <!-- Category chips -->
    <div class="cat-label">Category</div>
    <div class="cat-chips">
      {#each allCats as c}
      <button
        class="cat-chip"
        class:active={selectedCat === c.k}
        style="--cc:{c.color}"
        on:click={() => selectedCat = c.k}
        aria-pressed={selectedCat === c.k}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">{@html c.icon}</svg>
        {c.label}
      </button>
      {/each}
    </div>

    <!-- Date (collapsed unless tapping "today") -->
    <label class="field date-field">
      <span>Date</span>
      <input
        bind:value={dateStr}
        type="date"
        min={minDate}
        max={today}
      />
    </label>

    <!-- Actions -->
    <div class="acts">
      {#if editItem}
      <button class="btn btn-ghost btn-sm del-btn" on:click={handleDelete}>Delete</button>
      {/if}
      <button class="btn btn-ghost btn-sm" on:click={() => dispatch('close')}>Cancel</button>
      <button class="btn btn-primary" on:click={handleSave}>
        {editItem ? 'Save changes' : 'Add'}
      </button>
    </div>
  </div>
</div>

<style>
  .sheet-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0,0,0,.45);
    z-index: 100;
    display: flex;
    align-items: flex-end;
    animation: fade-in .15s ease;
  }

  @keyframes fade-in {
    from { opacity: 0; }
    to   { opacity: 1; }
  }

  .sheet {
    background: var(--card);
    border-radius: 24px 24px 0 0;
    padding: 12px 20px 0;
    padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 24px);
    width: 100%;
    max-width: 560px;
    margin: 0 auto;
    animation: slide-up .22s cubic-bezier(.32,0,.67,0);
  }

  @keyframes slide-up {
    from { transform: translateY(60%); }
    to   { transform: translateY(0); }
  }

  .sheet-handle {
    width: 36px; height: 4px;
    border-radius: 2px;
    background: var(--rule);
    margin: 0 auto 16px;
  }

  .sheet-title {
    font-size: 17px;
    font-weight: 700;
    color: var(--ink);
    margin-bottom: 20px;
  }

  /* Amount */
  .amt-wrap {
    display: flex;
    align-items: center;
    gap: 8px;
    background: var(--bg);
    border-radius: var(--r-md);
    padding: 12px 16px;
    margin-bottom: 14px;
  }

  .amt-prefix {
    font-size: 28px;
    font-weight: 700;
    color: var(--faint);
    line-height: 1;
  }

  .amt-input {
    flex: 1;
    font-size: 36px;
    font-weight: 800;
    border: none;
    background: transparent;
    color: var(--ink);
    outline: none;
    letter-spacing: -.02em;
    min-width: 0;
    padding: 0;
    line-height: 1;
    -moz-appearance: textfield;
  }
  .amt-input::-webkit-outer-spin-button,
  .amt-input::-webkit-inner-spin-button { -webkit-appearance: none; }

  /* Category chips */
  .cat-label {
    font-size: 12px;
    font-weight: 600;
    color: var(--soft);
    text-transform: uppercase;
    letter-spacing: .05em;
    margin-bottom: 10px;
    margin-top: 2px;
  }

  .cat-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 16px;
  }

  .cat-chip {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 7px 12px;
    border-radius: 20px;
    font-size: 13px;
    font-weight: 500;
    background: var(--bg);
    color: var(--soft);
    border: 1.5px solid var(--rule);
    transition: all .12s;
    cursor: pointer;
  }

  .cat-chip svg {
    width: 15px; height: 15px;
    stroke: currentColor;
    fill: none;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
    flex-shrink: 0;
  }

  .cat-chip.active {
    background: var(--cc);
    color: #fff;
    border-color: transparent;
  }

  .cat-chip.active svg { stroke: #fff; }

  /* Date field */
  .date-field { margin-bottom: 20px; }
  .opt { color: var(--faint); font-weight: 400; }

  /* Actions */
  .acts {
    display: flex;
    gap: 10px;
    align-items: center;
  }

  .del-btn { color: #EF4444; margin-right: auto; }
</style>
