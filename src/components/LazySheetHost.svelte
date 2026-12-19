<script lang="ts">
  // design-system 6.26 / ADR-006 §5 / L-15b. EAGER frame (scrim, title, close, focus trap) that loads a lazy sheet body
  // through lazy.ts and owns the Loading / Failed / Updated-since-opened states. The body never renders the frame.
  import { onMount } from 'svelte';
  import { loadSheet, probeDeploy, sheetFailure } from '$lib/lazy';
  import { focusTrap } from '$lib/actions/focusTrap';
  import { bottomSheet } from '$lib/actions/bottomSheet';
  import type { SheetKind, SheetLoadState, SheetPayload, SheetResult } from '$lib/types';

  export let kind: SheetKind;
  export let title: string;
  export let payload: SheetPayload = {};
  export let onClose: (r?: SheetResult) => void;

  // The loaded module's default export (a Svelte component). Typed loosely: the chunk is opaque to eager code.
  let Body: any = null;
  let state: SheetLoadState = 'loading';
  let attempt = 0;
  let busy = false;

  async function load() {
    busy = true; state = 'loading'; attempt++;
    try {
      Body = (await loadSheet(kind)).default;
      state = 'ready';
    } catch {
      const online = typeof navigator === 'undefined' || navigator.onLine !== false;
      state = sheetFailure(online, attempt, online ? await probeDeploy() : 'unknown');
    } finally { busy = false; }
  }
  onMount(load);

  const cancel = () => onClose();
  const reload = () => location.reload();
  const titleId = 'sheet-title-' + kind;
</script>

<div class="sheet-backdrop" use:bottomSheet={cancel} role="presentation" on:click|self={cancel}>
  <div class="sheet" class:side={kind === 'import'} role="dialog" aria-modal="true" aria-labelledby={titleId}
       aria-busy={busy} use:focusTrap={{ onEscape: cancel }}>
    <div class="sheet-handle" aria-hidden="true"></div>
    <header class="sheet-head">
      <h2 class="sheet-title" id={titleId} tabindex="-1">{title}</h2>
      <button class="x" type="button" aria-label="Close" on:click={cancel}>×</button>
    </header>

    {#if state === 'ready' && Body}
      <svelte:component this={Body} {payload} {onClose} />
    {:else if state === 'loading'}
      <div class="skel" aria-hidden="true"><span></span><span></span><span></span></div>
    {:else}
      <div class="fail" role="alert">
        {#if state === 'stale'}
          <p>Setu has been updated since you opened this page. Reload to get the new version. Your saved data isn't affected.</p>
          {#if payload.file}<p class="sub">You'll need to choose the file again after reloading.</p>{/if}
          <div class="acts">
            <button class="btn btn-secondary btn-sm" type="button" on:click={cancel}>Close</button>
            <button class="btn btn-primary btn-sm" type="button" data-testid="lazy-reload" on:click={reload}>Reload to update</button>
          </div>
        {:else}
          <p>This part of Setu couldn't load. Check your connection, then try again.</p>
          <p class="sub">Your saved data isn't affected.</p>
          <div class="acts">
            <button class="btn btn-secondary btn-sm" type="button" on:click={cancel}>Close</button>
            <button class="btn btn-primary btn-sm" type="button" data-testid="lazy-retry" aria-busy={busy} on:click={load}>
              {busy ? 'Trying again…' : 'Try again'}
            </button>
          </div>
        {/if}
      </div>
    {/if}
  </div>
</div>

<style>
  .sheet-backdrop {
    position: fixed; inset: 0; background: var(--scrim); z-index: var(--z-scrim);
    display: flex; align-items: flex-end; animation: fade-in .15s ease;
  }
  @keyframes fade-in { from { opacity: 0; } to { opacity: 1; } }
  .sheet {
    background: var(--card); border-radius: 24px 24px 0 0; width: 100%; max-width: var(--dialog-w); margin: 0 auto;
    padding: 12px 20px calc(env(safe-area-inset-bottom, 0px) + 20px);
    max-height: 92dvh; overflow-y: auto; z-index: var(--z-dialog);
  }
  .sheet-handle { width: 36px; height: 4px; border-radius: 2px; background: var(--rule); margin: 0 auto 12px; }
  .sheet-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
  .sheet-title { font-size: 17px; font-weight: 700; color: var(--ink); outline: none; }
  .x { width: 36px; height: 36px; border-radius: 50%; font-size: 22px; line-height: 1; color: var(--text-2); }
  .x:hover { background: var(--bg); }
  .x:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  .skel { display: grid; gap: 12px; padding: 8px 0 16px; }
  .skel span { height: 44px; border-radius: var(--r-sm); background: var(--bg); }
  .fail p { font-size: 14px; color: var(--ink); }
  .fail .sub { color: var(--text-2); font-size: var(--fs-meta); margin-top: 6px; }
  .acts { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }

  /* ≥1024: centred dialog (L-9); import is a right side sheet (design-system 6.10 / 6.11). */
  @media (min-width: 1024px) {
    .sheet-backdrop { align-items: center; justify-content: center; }
    .sheet {
      border-radius: var(--r-xl); box-shadow: var(--shadow-dialog); max-height: calc(100dvh - 96px);
      padding: 20px 24px 24px;
    }
    .sheet-handle { display: none; }
    .sheet.side {
      position: fixed; right: 0; top: 0; bottom: 0; max-height: none; height: 100dvh;
      border-radius: 24px 0 0 24px;
    }
  }
  @media (prefers-reduced-motion: reduce) { .sheet-backdrop { animation: none; } }
</style>
