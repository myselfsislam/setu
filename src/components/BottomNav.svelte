<script lang="ts">
  import { activeTab } from '$lib/store';
  import type { Tab } from '$lib/types';

  const items: { id: Tab; label: string; path: string }[] = [
    { id: 'home',     label: 'Home',     path: 'M3 12l9-9 9 9M5 10v9a1 1 0 001 1h4v-5h4v5h4a1 1 0 001-1v-9' },
    { id: 'spend',    label: 'Spending', path: 'M3 6h18M3 12h18M3 18h18M9 6v12' },
    { id: 'bills',    label: 'Bills',    path: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4' },
    { id: 'wealth',   label: 'Wealth',   path: 'M4 19h16M6 15l4-4 3 3 6-7M15 7h4v4' },
    { id: 'settings', label: 'Settings', path: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z' },
  ];

  // Tapping the tab you're on goes back to the top
  function select(id: Tab) {
    if ($activeTab === id) window.scrollTo({ top: 0, behavior: 'smooth' });
    else activeTab.set(id);
  }
</script>

<div class="bottom-nav" role="tablist" aria-label="Main navigation">
  {#each items as item}
    <button
      role="tab"
      aria-selected={$activeTab === item.id}
      class="nav-item"
      class:active={$activeTab === item.id}
      on:click={() => select(item.id)}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d={item.path} />
      </svg>
      <span>{item.label}</span>
    </button>
  {/each}
</div>

<style>
  .bottom-nav {
    position: fixed;
    bottom: 0; left: 0; right: 0;
    height: calc(var(--nav-h) + var(--safe-b));
    padding-bottom: var(--safe-b);
    background: var(--card);
    border-top: 1px solid var(--rule);
    display: flex;
    z-index: 100;
    -webkit-backdrop-filter: blur(20px);
    backdrop-filter: blur(20px);
    background-color: color-mix(in srgb, var(--card) 85%, transparent);
  }

  .nav-item {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    padding: 8px 4px;
    color: var(--faint);
    font-size: 10.5px;
    font-weight: 500;
    transition: color .15s;
    -webkit-tap-highlight-color: transparent;
  }

  .nav-item svg {
    width: 22px;
    height: 22px;
    transition: stroke .15s;
  }

  .nav-item.active {
    color: var(--indigo);
  }

  .nav-item.active svg {
    stroke: var(--indigo);
  }

  .nav-item:active { opacity: .7; }
</style>
