<script lang="ts">
  // design-system 6.19: one toast at a time, optional action (Undo), 8 s, paused on hover or focus-within.
  import { onDestroy } from 'svelte';
  export let message: string;
  export let action: string | null = null;
  export let testid: string | null = null;
  export let onAction: () => void = () => {};
  export let onDismiss: () => void;

  let timer: ReturnType<typeof setTimeout> | null = null;
  const start = () => { stop(); timer = setTimeout(onDismiss, 8000); };
  const stop = () => { if (timer) clearTimeout(timer); timer = null; };
  $: message, start();
  onDestroy(stop);
</script>

<div class="toast" role="status" on:mouseenter={stop} on:mouseleave={start} on:focusin={stop} on:focusout={start}>
  <span>{message}</span>
  {#if action}<button type="button" data-testid={testid} on:click={onAction}>{action}</button>{/if}
</div>

<style>
  .toast {
    position: fixed; bottom: calc(var(--nav-h) + var(--safe-b) + 14px); left: 50%; transform: translateX(-50%);
    z-index: var(--z-toast); display: flex; align-items: center; gap: 14px; max-width: calc(100vw - 24px);
    background: var(--ink); color: var(--card); font-size: 14px; font-weight: 600;
    padding: 10px 16px; border-radius: 50px; box-shadow: var(--shadow-md);
  }
  button { color: var(--card); font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
  button:focus-visible { outline: 2px solid var(--card); outline-offset: 2px; }
  @media (min-width: 768px) { .toast { bottom: var(--s-6); left: calc(50% + var(--rail-w) / 2); } }
  @media (min-width: 1024px) { .toast { left: calc(50% + var(--nav-w) / 2); } }
</style>
