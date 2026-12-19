<script lang="ts">
  // Header of every screen: title, plus the month switcher where there is one. Styled in styles/app.css.
  import { activeTab, appState, viewMonth } from '$lib/store';
  import { monthKey, shiftKey } from '$lib/daily';
  import { today } from '$lib/clock';
  import { mLabel } from '$lib/format';

  const TITLES: Record<string, string> = { home: 'Home', spend: 'Spending', bills: 'Bills', wealth: 'Wealth', settings: 'Settings' };
  const MONTHLY = ['home', 'spend', 'bills'];

  let scrollY = window.scrollY;
  $: current = monthKey($appState, $today);
  $: vm = $viewMonth ?? current;

  function go(n: number) {
    const next = shiftKey(vm, n);
    if (next <= current) viewMonth.set(next === current ? null : next);
  }
</script>

<svelte:window on:scroll={() => (scrollY = window.scrollY)} />

<header class="app-bar" class:scrolled={scrollY > 4}>
  <h1>{TITLES[$activeTab] ?? 'Setu'}</h1>
  {#if MONTHLY.includes($activeTab)}
  <div class="month-pill" role="group" aria-label="Month">
    <button on:click={() => go(-1)} aria-label="Previous month">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
    </button>
    <span aria-live="polite">{mLabel(vm)}</span>
    <button on:click={() => go(1)} aria-label="Next month" disabled={vm === current}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18l6-6-6-6" /></svg>
    </button>
  </div>
  {/if}
</header>
