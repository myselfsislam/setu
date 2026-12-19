<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { activeTab } from '$lib/store';
  import type { Nudge, Tab } from '$lib/types';

  export let nudge: Nudge;

  const dispatch = createEventDispatcher<{ dismiss: string }>();

  const ICONS: Record<string, string> = {
    shield:  'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
    card:    'M2 7h20v14H2zM2 11h20M6 15h4',
    home:    'M3 12l9-9 9 9M5 10v9a1 1 0 001 1h4v-5h4v5h4a1 1 0 001-1v-9',
    chart:   'M4 19h16M6 15l4-4 3 3 6-7',
    rupee:   'M6 3h12M6 8h12M9 3v18M9 8c5 0 7 2.5 7 5s-2 5-7 5',
    clock:   'M12 22a10 10 0 100-20 10 10 0 000 20zM12 6v6l4 2',
  };

  function handleCTA() {
    const [type, val] = nudge.action.split(':');
    if (type === 'tab' && val) activeTab.set(val as Tab);
  }
</script>

<article class="nudge tone-{nudge.tone}" role="status">
  <div class="nudge-icon" aria-hidden="true">
    <svg viewBox="0 0 24 24">
      <path d={ICONS[nudge.icon] ?? ICONS.chart} />
    </svg>
  </div>

  <div class="nudge-body">
    <p class="nudge-title">{nudge.title}</p>
    <p class="nudge-text">{nudge.body}</p>
    <div class="nudge-actions" class:bare={!nudge.cta}>
      {#if nudge.cta}<button class="nudge-cta" on:click={handleCTA}>{nudge.cta}</button>{/if}
      <button class="nudge-dismiss" on:click={() => dispatch('dismiss', nudge.id)} aria-label="Dismiss">
        <svg viewBox="0 0 24 24">
          <path d="M18 6L6 18M6 6l12 12" />
        </svg>
      </button>
    </div>
  </div>
</article>

<style>
  .nudge {
    position: relative;
    display: flex;
    gap: 14px;
    background: var(--card);
    border-radius: var(--r-lg);
    padding: 16px;
    box-shadow: var(--shadow-sm);
    animation: slide-in .2s cubic-bezier(.4,0,.2,1);
  }

  @keyframes slide-in {
    from { opacity: 0; transform: translateY(6px); }
    to   { opacity: 1; transform: translateY(0); }
  }

  .nudge-icon {
    flex-shrink: 0;
    width: 40px; height: 40px;
    border-radius: 12px;
    display: grid; place-items: center;
  }

  .nudge-icon svg { width: 20px; height: 20px; }

  .nudge-body { flex: 1; min-width: 0; }

  .nudge-title {
    font-weight: 700; font-size: 14px; line-height: 1.3; margin-bottom: 3px;
  }

  .nudge-text {
    font-size: 13px; color: var(--soft); line-height: 1.5; margin-bottom: 10px;
  }

  .nudge-actions { display: flex; align-items: center; gap: 8px; }

  .nudge-actions.bare { position: absolute; top: 8px; right: 8px; }   /* only the close button: top corner */
  .nudge-title { padding-right: 28px; }

  .nudge-cta {
    font-size: 13px; font-weight: 700; color: var(--tone, var(--indigo));
    background: none; border: none; padding: 0; cursor: pointer;
    text-decoration: underline; text-underline-offset: 2px;
  }

  .nudge-dismiss {
    margin-left: auto;
    width: 28px; height: 28px;
    border-radius: 50%;
    background: var(--rule);
    display: grid; place-items: center;
    flex-shrink: 0;
  }

  .nudge-dismiss svg { width: 14px; height: 14px; color: var(--soft); }
  .nudge-dismiss:hover { background: color-mix(in srgb, var(--rule) 70%, var(--ink)); }

  /* Tone colours */
  .tone-indigo  { --tone: var(--indigo);   }
  .tone-rani    { --tone: var(--rani);     }
  .tone-marigold{ --tone: var(--marigold); }
  .tone-mint    { --tone: var(--mint);     }
  .tone-teal    { --tone: var(--teal);     }

  .tone-indigo   .nudge-icon { background: var(--t-indigo);   color: var(--indigo);   }
  .tone-rani     .nudge-icon { background: var(--t-rani);     color: var(--rani);     }
  .tone-marigold .nudge-icon { background: var(--t-marigold); color: var(--marigold); }
  .tone-mint     .nudge-icon { background: var(--t-mint);     color: var(--mint);     }
  .tone-teal     .nudge-icon { background: var(--t-teal);     color: var(--teal);     }
</style>
