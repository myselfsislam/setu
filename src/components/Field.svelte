<script lang="ts">
  // One amount field (with its £, ₹ or % sign) or, with `day`, a day-of-month picker. Styles: views/Settings.svelte.
  export let label: string;
  export let value: string;
  export let sym = '£';
  export let placeholder = '0';
  export let day = '';            // text after each day, e.g. ' of the month'
  const ordinal = (n: number) => n + (n % 10 > 3 || n % 10 < 1 || (n > 10 && n < 14) ? 'th' : ['st', 'nd', 'rd'][n % 10 - 1]);
</script>

<div class="field set">
  <span class="field-label" aria-hidden="true">{label}</span>
  {#if day}
  <select aria-label={label} bind:value on:change>
    {#each { length: 31 } as _, i}<option value={String(i + 1)}>{ordinal(i + 1)}{i === 30 ? ' or last day' : day}</option>{/each}
  </select>
  {:else}
  <div class="adorn" class:suf={sym === '%'}>
    <span class="adorn-sym" aria-hidden="true">{sym}</span>
    <input aria-label={label} bind:value type="number" inputmode="decimal" step="any" {placeholder} on:blur />
  </div>
  {/if}
  <slot />
</div>
