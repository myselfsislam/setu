<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { activeTab, appState, fxRate, refreshFx } from '$lib/store';
  import AppBar from './components/AppBar.svelte';
  import BottomNav from './components/BottomNav.svelte';
  import HomeView from './views/Home.svelte';
  import SpendView from './views/Spend.svelte';
  import BillsView from './views/Bills.svelte';
  import SettingsView from './views/Settings.svelte';
  import WealthView from './views/Wealth.svelte';
  import ComingSoon from './views/ComingSoon.svelte';
  import { RESTORED_FLAG } from '$lib/backup';

  let restoredMsg = false;

  // Each tab keeps its own scroll position, like a native app
  const scrollPos: Record<string, number> = {};
  let shownTab: string = $activeTab;
  $: if ($activeTab !== shownTab) showTab($activeTab);
  async function showTab(tab: string) {
    scrollPos[shownTab] = window.scrollY;
    shownTab = tab;
    await tick();
    window.scrollTo(0, scrollPos[tab] ?? 0);
  }

  // Skip link: every screen's root carries id="main" tabindex="-1"
  function focusMain(e: MouseEvent) {
    const m = document.getElementById('main');
    if (!m) return;
    e.preventDefault();
    m.focus();
  }

  onMount(() => {
    // Pull latest FX rate in background; use cached if same day
    refreshFx();
    // Confirm a backup restore that just reloaded the page
    try {
      if (sessionStorage.getItem(RESTORED_FLAG)) {
        sessionStorage.removeItem(RESTORED_FLAG);
        restoredMsg = true;
        setTimeout(() => { restoredMsg = false; }, 4000);
      }
    } catch {}
    // Reload state if another tab updates localStorage
    window.addEventListener('storage', e => {
      if (e.key === 'setu-v1') appState.reload();
    });
  });

  const COMING_SOON: Record<string, { title: string; description: string }> = {
    plan: {
      title: 'Your plan',
      description: 'Goals, freedom number, and ILR tracker are being rebuilt. Use the current version while we migrate it.',
    },
  };
</script>

<div id="setu-app">
  <a class="skip" href="#main" on:click={focusMain}>Skip to content</a>
  <BottomNav />
  <AppBar />
  {#if $activeTab === 'home'}
    <HomeView />
  {:else if $activeTab === 'spend'}
    <SpendView />
  {:else if $activeTab === 'bills'}
    <BillsView />
  {:else if $activeTab === 'wealth'}
    <WealthView />
  {:else if $activeTab === 'settings'}
    <SettingsView />
  {:else if $activeTab in COMING_SOON}
    <ComingSoon {...COMING_SOON[$activeTab]} />
  {/if}

  {#if restoredMsg}<div class="restored" role="status">Backup restored. Your data is back.</div>{/if}
</div>

<style>
  #setu-app {
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    background: var(--bg);
  }
  .restored {
    position: fixed; left: 50%; transform: translateX(-50%);
    bottom: calc(var(--nav-h) + var(--safe-b) + 14px); z-index: 120;
    background: var(--ink); color: var(--card); font-size: 14px; font-weight: 600;
    padding: 10px 16px; border-radius: 50px; box-shadow: var(--shadow-md); white-space: nowrap;
  }
  /* Shell (ADR-003, design-system §4.1): one nav DOM; 768–1023 rail, ≥1024 side nav. Mobile untouched. */
  @media (min-width: 768px) {
    #setu-app {
      display: grid;
      grid-template-columns: var(--rail-w) minmax(0, 1fr);
      grid-auto-rows: min-content;
      align-items: start;
    }
    #setu-app > :global(:not(.nav-shell):not(.skip):not(.restored)) { grid-column: 2; grid-row: 1; min-width: 0; }
    .restored { bottom: var(--s-6); left: calc(50% + var(--rail-w) / 2); }
  }
  @media (min-width: 1024px) {
    #setu-app { grid-template-columns: var(--nav-w) minmax(0, 1fr); }
    .restored { left: calc(50% + var(--nav-w) / 2); }
  }
</style>
