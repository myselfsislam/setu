<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { activeTab, appState, broken, followHide, hideMoney, HIDE_KEY, openSheet, refreshFx, sheet, syncEnabled, undo } from '$lib/store';
  import { prefetchSheets, refreshWealth, startSync } from '$lib/lazy';
  import AppBar from './components/AppBar.svelte';
  import BottomNav from './components/BottomNav.svelte';
  import HomeView from './views/Home.svelte';
  import SpendView from './views/Spend.svelte';
  import BillsView from './views/Bills.svelte';
  import SettingsView from './views/Settings.svelte';
  import WealthView from './views/Wealth.svelte';
  import Recovery from './components/Recovery.svelte';
  import LazySheetHost from './components/LazySheetHost.svelte';
  import Toast from './components/Toast.svelte';
  import type { SheetResult, UndoToken } from '$lib/types';
  import { RESTORED_FLAG } from '$lib/backup';
  import { setHidden } from '$lib/format';

  let restoredMsg = '';

  let toast: { message: string; token?: UndoToken } | null = null;
  function closeSheet(r?: SheetResult) {
    sheet.set(null);
    if (r?.message) toast = { message: r.message, token: r.token };
  }
  function undoLast() {
    if (!toast?.token) return;
    const r = undo(toast.token);
    if (r.ok) refreshWealth();   // the list that came back may hold older prices
    toast = { message: r.ok ? 'Undone.' : r.reason === 'changed' ? "Can't undo: your data changed since." : "Couldn't undo: storage is full." };
  }

  // Spending always shows its amounts. The key below draws the screen again when this changes.
  $: hidden = setHidden($hideMoney && $activeTab !== 'spend');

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

  /** Links in account emails come back here with a token in the address, and the old app sends people to #account. */
  function readLink() {
    const h = location.hash.slice(1);
    if (h !== 'account' && !/(^|&)(access_token|error_description)=/.test(h)) return;
    history.replaceState(null, '', location.pathname);
    if (broken) return;
    openSheet('account', 'Your account', { link: h === 'account' ? '' : h });
  }

  onMount(() => {
    // Pull latest FX rate in background; use cached if same day
    refreshFx();
    document.addEventListener('visibilitychange', refreshFx);
    prefetchSheets();
    if (!broken && syncEnabled()) startSync();
    readLink();
    window.addEventListener('hashchange', readLink);
    // Confirm a backup restore that just reloaded the page
    try {
      const did = sessionStorage.getItem(RESTORED_FLAG);
      if (did) {
        sessionStorage.removeItem(RESTORED_FLAG);
        restoredMsg = did === '1' ? 'Backup restored' : did;
        setTimeout(() => { restoredMsg = ''; }, 4000);
      }
    } catch {}
    // Reload state if another tab updates localStorage
    window.addEventListener('pageshow', e => { if (e.persisted) appState.reload(); });
    window.addEventListener('storage', e => {
      if (e.key === 'setu-v1') appState.reload();
      if (e.key === HIDE_KEY || e.key === null) followHide();
    });
  });

</script>

<svelte:boundary>
{#snippet failed()}<Recovery />{/snippet}
{#if broken}<Recovery />{:else}
<div id="setu-app" class:hide-money={hidden}>
  <a class="skip" href="#main" on:click={focusMain}>Skip to content</a>
  <BottomNav />
  <AppBar />
  {#key hidden}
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
  {/key}

  {#if $sheet}<LazySheetHost {...$sheet} onClose={closeSheet} />{/if}
  {#if toast}
    <Toast message={toast.message} action={toast.token ? 'Undo' : null} testid="toast-undo" onAction={undoLast} onDismiss={() => (toast = null)} />
  {/if}
  {#if restoredMsg}<div class="restored" role="status">{restoredMsg}. Your data is here.</div>{/if}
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
