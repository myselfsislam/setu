<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { activeTab, appState, broken, refreshFx } from '$lib/store';
  import AppBar from './components/AppBar.svelte';
  import BottomNav from './components/BottomNav.svelte';
  import HomeView from './views/Home.svelte';
  import SpendView from './views/Spend.svelte';
  import BillsView from './views/Bills.svelte';
  import SettingsView from './views/Settings.svelte';
  import WealthView from './views/Wealth.svelte';
  import Recovery from './components/Recovery.svelte';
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
    window.addEventListener('pageshow', e => { if (e.persisted) appState.reload(); });
    window.addEventListener('storage', e => {
      if (e.key === 'setu-v1') appState.reload();
    });
  });

</script>

<svelte:boundary>
{#snippet failed()}<Recovery />{/snippet}
{#if broken}<Recovery />{:else}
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
  {/if}

  {#if restoredMsg}<div class="restored" role="status">Backup restored. Your data is back.</div>{/if}
</div>
{/if}
</svelte:boundary>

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
  /* The layout for each screen size is in styles/phone.css and styles/wide.css. */
  @media (min-width: 768px) { .restored { bottom: var(--s-6); left: calc(50% + var(--rail-w) / 2); } }
  @media (min-width: 1024px) { .restored { left: calc(50% + var(--nav-w) / 2); } }
</style>
