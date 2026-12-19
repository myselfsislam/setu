<script lang="ts">
  import { activeTab } from '$lib/store';
  import type { Tab } from '$lib/types';
  import TrustBadge from './TrustBadge.svelte';

  const logo = import.meta.env.BASE_URL + 'icons/setu-192.png';

  const items: { id: Tab; label: string; path: string }[] = [
    { id: 'home',     label: 'Home',     path: 'M3 12l9-9 9 9M5 10v9a1 1 0 001 1h4v-5h4v5h4a1 1 0 001-1v-9' },
    { id: 'spend',    label: 'Spending', path: 'M3 6h18M3 12h18M3 18h18M9 6v12' },
    { id: 'bills',    label: 'Bills',    path: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4' },
    { id: 'wealth',   label: 'Wealth',   path: 'M4 19h16M6 15l4-4 3 3 6-7M15 7h4v4' },
    { id: 'plan',     label: 'Plan',     path: 'M14.106 5.553a2 2 0 001.788 0l3.659-1.83A1 1 0 0121 4.619v12.764a1 1 0 01-.553.894l-4.553 2.277a2 2 0 01-1.788 0l-4.212-2.106a2 2 0 00-1.788 0l-3.659 1.83A1 1 0 013 19.381V6.618a1 1 0 01.553-.894l4.553-2.277a2 2 0 011.788 0zM15 5.764v15M9 3.236v15' },
    { id: 'settings', label: 'Settings', path: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z' },
  ];

  // Choosing the screen you're on goes back to the top
  function select(id: Tab) {
    if ($activeTab === id) window.scrollTo({ top: 0, behavior: 'smooth' });
    else activeTab.set(id);
  }
</script>

<!-- One nav DOM at every width (ADR-003). nav-shell is display:contents below 768, so the 375 box tree is unchanged.
     Wordmark and footer sit outside the tablist (a tablist may only own tabs) and are hidden below 768. -->
<nav class="nav-shell" aria-label="Main">
<div class="wordmark"><img src={logo} alt="" width="28" height="28" /><span>Setu</span></div>
<div class="bottom-nav" role="tablist" aria-label="Main navigation">
  {#each items as item}
    <button
      role="tab"
      aria-selected={$activeTab === item.id}
      class="nav-item"
      class:only-wide={item.id === 'plan'}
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
<div class="nav-foot"><TrustBadge variant="compact" /></div>
</nav>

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

  /* ── Desktop (design-system §4.2). Everything below 768 above this line is unchanged. ── */
  .nav-shell { display: contents; }
  .wordmark, .nav-foot { display: none; }

  @media (min-width: 768px) {
    .nav-shell {
      display: flex; flex-direction: column; grid-column: 1; grid-row: 1;
      position: sticky; top: 0; height: 100dvh; z-index: var(--z-nav);
      background: var(--card); border-right: 1px solid var(--rule);
    }
    .bottom-nav {
      position: static; height: auto; padding: var(--s-4) 4px; border-top: 0;
      flex-direction: column; gap: 4px; align-items: center;
      backdrop-filter: none; -webkit-backdrop-filter: none; background: transparent;
    }
    .nav-item { flex: none; width: 72px; height: 64px; color: var(--text-2); font-size: 11px; border-radius: var(--r-sm); }
    .nav-item.active { color: var(--accent-ink); font-weight: 600; }
    .nav-item.active svg { stroke: var(--accent-ink); }
    .nav-item.active svg { background: var(--t-indigo); border-radius: 16px; padding: 4px 17px; box-sizing: content-box; }
    .nav-item:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  }
  @media (min-width: 1024px) {
    .wordmark {
      display: flex; align-items: center; gap: 10px; padding: var(--s-5) var(--s-5) var(--s-3);
      font-size: 17px; font-weight: 800; letter-spacing: -.02em; color: var(--ink);
    }
    .wordmark img { border-radius: 8px; }
    .bottom-nav { align-items: stretch; padding: var(--s-2) var(--s-3); }
    .nav-item {
      width: auto; height: 40px; flex-direction: row; justify-content: flex-start; gap: 12px;
      padding: 0 12px; font-size: 14px; border-radius: 12px;
    }
    .nav-item svg { width: 20px; height: 20px; }
    .nav-item.active { background: var(--t-indigo); }
    .nav-item.active svg { background: none; padding: 0; }
    .nav-item:hover:not(.active) { background: var(--bg); }
    .nav-foot { display: block; margin-top: auto; padding: var(--s-4) var(--s-5) var(--s-5); }
  }
</style>
