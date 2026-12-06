<script lang="ts">
  import { onMount } from 'svelte';
  import { activeTab, appState, fxRate, refreshFx } from '$lib/store';
  import BottomNav from './components/BottomNav.svelte';
  import HomeView from './views/Home.svelte';
  import ComingSoon from './views/ComingSoon.svelte';

  onMount(() => {
    // Pull latest FX rate in background; use cached if same day
    refreshFx();
    // Reload state if another tab updates localStorage
    window.addEventListener('storage', e => {
      if (e.key === 'setu-v1') appState.reload();
    });
  });

  const COMING_SOON: Record<string, { title: string; description: string }> = {
    spend: {
      title: 'Spending log',
      description: 'The full spending log view is being rebuilt in the new architecture. Use the current version while we migrate it.',
    },
    bills: {
      title: 'Bills & commitments',
      description: 'Bill tracking and regular payments are being rebuilt. Use the current version while we migrate it.',
    },
    wealth: {
      title: 'Wealth tracker',
      description: 'Portfolio, growth, and autopilot views are being rebuilt. Use the current version while we migrate it.',
    },
    plan: {
      title: 'Your plan',
      description: 'Goals, freedom number, and ILR tracker are being rebuilt. Use the current version while we migrate it.',
    },
    settings: {
      title: 'Settings',
      description: 'Settings are being promoted to a full view. Use the current version while we migrate it.',
    },
  };
</script>

<div id="setu-app">
  {#if $activeTab === 'home'}
    <HomeView />
  {:else if $activeTab in COMING_SOON}
    <ComingSoon {...COMING_SOON[$activeTab]} />
  {/if}

  <BottomNav />
</div>

<style>
  #setu-app {
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    background: var(--bg);
  }
</style>
