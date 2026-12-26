<script lang="ts">
  // LAZY chunk, shown by LazySheetHost: log or change one spending entry.
  import { onMount } from 'svelte';
  import { appState } from '$lib/store';
  import { today as day } from '$lib/clock';
  import { addDays } from '$lib/daily';
  import { allCats } from '$lib/categories';
  import { addEntries, changeEntry, payable, removeEntry, usualIsa } from '$lib/wealth/isaLink';
  import IsaPick from './IsaPick.svelte';
  import type { SheetPayload, SheetResult, SpendItem } from '$lib/types';

  export let payload: SheetPayload = {};
  export let onClose: (r?: SheetResult) => void;
  const editItem = payload.item ?? null, onSaved = payload.onSaved ?? (() => {});

  $: C = allCats($appState);

  let amt = '';
  let note = '';
  let selectedCat = 'other';
  let dateStr = '';
  let amtEl: HTMLInputElement;
  // An entry saved without an ISA stays that way until one is chosen
  const was = editItem?.cat === 'invest' ? editItem.isa ?? 'none' : undefined;
  let isa = was ?? usualIsa($appState), missing = false, err = '';

  $: today = $day;

  onMount(() => {
    if (editItem) {
      amt      = String(editItem.amt);
      note     = editItem.note ?? '';
      selectedCat = editItem.cat;
      dateStr  = editItem.date;
    } else dateStr = today;
    setTimeout(() => amtEl?.focus(), 80);
  });

  function uid(): string {
    return 'x' + Math.random().toString(36).slice(2, 9);
  }

  function handleSave() {
    const a = parseFloat(amt);
    if (!(a > 0)) { amtEl?.focus(); return; }

    const invest = selectedCat === 'invest', canPick = payable($appState).length > 0;
    if (invest && canPick && !isa) { missing = true; return; }

    const dt = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : today;
    const item: SpendItem = {
      id:      editItem?.id ?? uid(),
      date:    dt,
      cat:     selectedCat,
      amt:     Math.round(a * 100) / 100,
      note:    note.trim() || undefined,
      created: editItem?.created ?? Date.now(),
      isa:     invest && isa && isa !== 'none' ? isa : undefined,
    };

    if (!write(s => (editItem ? changeEntry(s, item, today) : addEntries(s, [item], today)))) return;
    onSaved(item, () => appState.update(s => removeEntry(s, item.id, $day)));
    onClose();
  }
  function write(fn: Parameters<typeof appState.tryUpdate>[0]): boolean {
    err = appState.tryUpdate(fn).ok ? '' : 'Couldn’t save: storage on this device is full or blocked. Nothing has changed.';
    return !err;
  }

  function handleDelete() {
    if (!editItem || !write(s => removeEntry(s, editItem.id, today))) return;
    onSaved(null);
    onClose();
  }

  // Min date: 1 year back
  $: minDate = addDays(today, -366);
</script>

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
  {#each C as c}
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

{#if selectedCat === 'invest'}<IsaPick bind:value={isa} amt={parseFloat(amt)} {was} {missing} />{/if}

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

{#if err}<p class="err" role="alert">{err}</p>{/if}
<!-- Actions -->
<div class="acts">
  {#if editItem}
  <button class="btn btn-ghost btn-sm del-btn" on:click={handleDelete}>Delete</button>
  {/if}
  <button class="btn btn-ghost btn-sm" on:click={() => onClose()}>Cancel</button>
  <button class="btn btn-primary" on:click={handleSave}>
    {editItem ? 'Save changes' : 'Add'}
  </button>
</div>

<style>
  .err { color: var(--neg-ink); font-size: 14px; margin-bottom: 10px; }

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
