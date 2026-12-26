<script lang="ts">
  // LAZY, part of the spending forms: which ISA an investment was paid into.
  import { appState } from '$lib/store';
  import { gbp2 } from '$lib/format';
  import { isaName, payable } from '$lib/wealth/isaLink';

  /** '' = not chosen yet, 'none' = no ISA */
  let { value = $bindable(), amt, was, missing = false }: { value: string; amt: number; was?: string; missing?: boolean } = $props();
  const L = $derived(payable($appState)), h = $derived(L.find(x => x.id === value));
  let box = $state<HTMLSelectElement>();
  $effect(() => { if (missing && !value) box?.focus(); });   // it may be scrolled out of sight
</script>

{#if L.length}
<div class="field set isa-pick">
  <span class="field-label" aria-hidden="true">Paid into</span>
  <select bind:this={box} aria-label="Paid into" bind:value aria-invalid={missing && !value}>
    {#if !value}<option value="" disabled>Choose an ISA</option>{/if}
    {#each L as x (x.id)}<option value={x.id}>{isaName(x)}</option>{/each}
    <option value="none">Not an ISA</option>
  </select>
  {#if missing && !value}<small class="bad" role="alert">Choose which ISA this went into, or “Not an ISA”.</small>
  {:else if h?.sip && value !== was}<small>Setu already adds {gbp2(h.sip.amt)} to this ISA every month. Choose it only if this is extra.</small>
  {:else if h && value !== was}<small>{amt > 0 ? gbp2(amt) : 'The amount'} is added to this ISA’s balance and what you’ve paid in. If its balance already includes it, choose “Not an ISA”.</small>
  {:else if h}<small>Changing or deleting this entry changes the ISA too.</small>{/if}
</div>
{:else}
<p class="none">Add your ISA in Wealth first if you want this to update it.</p>
{/if}

<style>
  .isa-pick { margin-bottom: 16px; }
  small, .none { font-size: 13px; line-height: 1.45; color: var(--text-2); }
  .none { margin: 0 0 16px; }
  .bad { color: var(--neg-ink); }
</style>
