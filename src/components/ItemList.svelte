<script lang="ts">
  // A list of payments that open a form, with an add button. Used by Settings.
  export let rows: { name: string; amt: string; freq?: string; open: () => void }[];
  export let empty: string;
  export let add: string;
  export let onAdd: () => void;
</script>

{#if rows.length}
<div class="items-list">
  {#each rows as r}
  <button class="item-row" on:click={r.open}>
    <span class="item-name">{r.name}</span>
    <span class="item-right">
      <span class="item-amt">{r.amt}</span>
      <span class="item-freq">{r.freq ?? '/mo'}</span>
      <svg viewBox="0 0 24 24" class="chev" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>
    </span>
  </button>
  {/each}
</div>
{:else}
<p class="empty-hint">{empty}</p>
{/if}
<button class="add-btn" on:click={onAdd}>
  <svg viewBox="0 0 24 24" stroke-width="2.5" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
  {add}
</button>

<style>
  .items-list {
    border: 1.5px solid var(--rule);
    border-radius: var(--r-md);
    overflow: hidden;
    margin-bottom: 12px;
  }
  .item-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 12px 14px;
    border-bottom: 1px solid var(--rule);
    background: none;
    width: 100%;
    text-align: left;
    cursor: pointer;
    transition: background .1s;
  }
  .item-row:last-child { border-bottom: none; }
  .item-row:active { background: var(--bg); }
  .item-name  { font-size: 14px; font-weight: 500; color: var(--ink); }
  .item-right { display: flex; align-items: center; gap: 2px; flex-shrink: 0; }
  .item-amt   { font-size: 14px; font-weight: 600; color: var(--soft); }
  .item-freq  { font-size: 12px; color: var(--faint); margin-right: 4px; }
  .chev       { width: 16px; height: 16px; color: var(--faint); }

  .empty-hint {
    font-size: 13px;
    color: var(--faint);
    margin-bottom: 12px;
    line-height: 1.5;
  }

  .add-btn {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
    font-weight: 600;
    color: var(--indigo);
    background: var(--t-indigo);
    border: none;
    border-radius: var(--r-sm);
    padding: 11px 16px;
    width: 100%;
    cursor: pointer;
    transition: opacity .1s;
  }
  .add-btn:active { opacity: .8; }
  .add-btn svg { width: 16px; height: 16px; flex-shrink: 0; }
</style>
