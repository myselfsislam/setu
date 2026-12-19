<script lang="ts">
  // design-system §6.20 / SEC-D11: the copy is truthful by state (legacy sync on or off).
  import { syncEnabled } from '$lib/store';
  export let variant: 'compact' | 'inline' = 'inline';
  const synced = syncEnabled();
</script>

<p class="trust {variant}" data-testid="trust-badge">
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
    <path d="m9 12 2 2 4-4" />
  </svg>
  <span>{synced ? 'Your data is on this device and syncs through the full app.' : 'Your data stays on this device. Sync is off.'}</span>
</p>

<style>
  .trust { display: flex; gap: 8px; align-items: flex-start; font-size: var(--fs-meta); line-height: 1.45; color: var(--text-2); }
  .trust svg { width: 16px; height: 16px; flex-shrink: 0; margin-top: 1px; color: var(--pos-ink); }
  .compact { font-size: 12px; }
</style>
