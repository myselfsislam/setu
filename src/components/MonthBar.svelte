<script lang="ts">
  // Month navigation shared by Home, Spending and Bills. viewMonth null = the current month.
  import { appState, viewMonth } from '$lib/store';
  import { monthKey, shiftKey } from '$lib/daily';
  import { today } from '$lib/clock';
  import { mLabel } from '$lib/format';

  $: cur = monthKey($appState, $today);
  $: vm = $viewMonth ?? cur;
  function go(n: number) {
    const k = shiftKey(vm, n);
    viewMonth.set(k >= cur ? null : k);
  }
</script>

<div class="month-bar">
  {#each [-1, 1] as n}
  <button class="month-btn" style="order:{n}" on:click={() => go(n)} aria-label={n < 0 ? 'Previous month' : 'Next month'} disabled={n > 0 && vm >= cur}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <path d={n < 0 ? 'M15 18l-6-6 6-6' : 'M9 18l6-6-6-6'} />
    </svg>
  </button>
  {/each}
  <span class="month-label">{mLabel(vm)}</span>
</div>

<style>
  .month-bar { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px 8px; gap: 8px; }
  .month-label { font-size: 14px; font-weight: 600; color: var(--soft); letter-spacing: .02em; }
  .month-btn { width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; color: var(--soft); transition: background .12s; }
  .month-btn:hover { background: var(--rule); }
  .month-btn:disabled { opacity: .3; pointer-events: none; }
  .month-btn svg { width: 18px; height: 18px; }
</style>
