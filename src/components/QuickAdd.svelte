<script lang="ts">
  // Two ways to add spending without typing. Both open QuickSheet, where you check it before it's saved.
  import { openSheet } from '$lib/store';
  function pick(e: Event) {
    const el = e.currentTarget as HTMLInputElement, file = el.files?.[0];
    el.value = '';   // the same picture can be chosen again
    if (file) openSheet('quick', 'Add from a bill', { file });
  }
</script>

<div class="quick">
  <button class="btn btn-tonal btn-sm" on:click={() => openSheet('quick', 'Say what you spent')}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3"/></svg>Say it</button>
  <label class="btn btn-tonal btn-sm">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4zM12 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6"/></svg>Scan a bill
    <input type="file" accept="image/*" aria-label="Scan a bill: choose a screenshot or photo" on:change={pick} /></label>
</div>

<style>
  .quick { display: flex; gap: 8px; flex: 1; }
  .quick .btn { flex: 1; gap: 6px; position: relative; padding-inline: 8px; white-space: nowrap; }
  svg { width: 18px; height: 18px; flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  input { position: absolute; inset: 0; width: 100%; opacity: 0; cursor: pointer; }
  label:focus-within { outline: 2px solid var(--focus); outline-offset: 2px; }
</style>
