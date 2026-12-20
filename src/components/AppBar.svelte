<script lang="ts">
  // Header of every screen: title, plus the month switcher where there is one. Styled in styles/app.css.
  import { activeTab, appState, hideMoney, toggleHide, viewMonth } from '$lib/store';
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
  <div class="bar-end">
  <!-- On Home always; on the other tabs it covers, only to show the amounts again -->
  {#if $activeTab === 'home' || ($hideMoney && $activeTab !== 'spend')}
  <button class="eye" on:click={toggleHide} aria-pressed={$hideMoney} aria-label="Hide amounts" title={$hideMoney ? 'Show amounts' : 'Hide amounts'}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6" />{#if $hideMoney}<path d="M4 4l16 16" />{/if}</svg>
  </button>
  {/if}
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
  </div>
</header>
