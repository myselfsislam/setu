<script lang="ts">
  // Home cards that only appear where there is room for them (768px and up, see styles/wide.css).
  import { appState, fxRate, viewMonth, activeTab } from '$lib/store';
  import { mKey, billsFor } from '$lib/finance';
  import { gbp, gbp2, inrCompact, shortDate } from '$lib/format';
  import { cats, catColor, catIcon, isInv } from '$lib/categories';

  export let card: 'spend' | 'bills' | 'wealth';

  $: recent = card !== 'spend' ? [] : $appState.items.filter(x => !isInv(x))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.created ?? 0) - (a.created ?? 0))).slice(0, 6);
  $: labels = cats($appState);
  const label = (k: string, all: typeof labels) => all.find(c => c.k === k)?.label ?? 'Spending';

  $: bills = card !== 'bills' ? [] : billsFor($appState, $viewMonth ?? mKey($appState), $fxRate);
  $: unpaid = bills.filter(b => !b.paid).sort((a, b) => (a.due < b.due ? -1 : 1));

  $: holdings = (Array.isArray($appState.holdings) ? $appState.holdings : []).filter(h => h && typeof h === 'object');
  $: india = holdings.filter(h => h.cty === 'in').reduce((t, h) => t + (+h.value || 0), 0);
  $: uk = holdings.filter(h => h.cty !== 'in').reduce((t, h) => t + (+h.value || 0), 0);
</script>

{#if card === 'spend' && recent.length}
<section class="card wide-only ov">
  <header><h2>Recent spending</h2><button on:click={() => activeTab.set('spend')}>See all</button></header>
  <ul>
    {#each recent as x (x.id)}
    <li>
      <span class="av" style="--cc:{catColor(x.cat)}"><svg viewBox="0 0 24 24" aria-hidden="true">{@html catIcon(x.cat)}</svg></span>
      <span class="what"><b>{x.note || label(x.cat, labels)}</b><small>{label(x.cat, labels)} · {shortDate(x.date)}</small></span>
      <span class="amt"><b>{gbp2(x.amt)}</b><small>{inrCompact(x.amt * $fxRate)}</small></span>
    </li>
    {/each}
  </ul>
</section>
{:else if card === 'bills' && bills.length}
<section class="card wide-only ov">
  <header><h2>Bills to pay</h2><button on:click={() => activeTab.set('bills')}>See all</button></header>
  {#if unpaid.length}
  <ul>
    {#each unpaid.slice(0, 4) as b (b.key)}
    <li>
      <span class="what"><b>{b.name}</b><small>Due {shortDate(b.due)}</small></span>
      <span class="amt"><b>{gbp2(b.amtGBP)}</b></span>
    </li>
    {/each}
  </ul>
  {:else}<p>All {bills.length} paid this month.</p>{/if}
</section>
{:else if card === 'wealth' && holdings.length}
<section class="card wide-only ov">
  <header><h2>Investments</h2><button on:click={() => activeTab.set('wealth')}>See all</button></header>
  <p class="total"><b>{gbp(uk + india / ($fxRate || 1))}</b> ≈ {inrCompact(uk * $fxRate + india)}</p>
  <p>India {inrCompact(india)} · UK {gbp(uk)}</p>
</section>
{/if}

<style>
  .ov { padding: 18px 20px; }
  header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
  h2 { font-size: 16px; font-weight: 700; }
  header button { color: var(--accent-ink); font-size: 14px; font-weight: 600; padding: 4px 8px; margin-right: -8px; border-radius: 8px; }
  header button:hover { background: var(--t-indigo); }
  ul { list-style: none; }
  li { display: flex; align-items: center; gap: 12px; padding: 10px 0; }
  li + li { border-top: 1px solid var(--rule); }
  .av { width: 36px; height: 36px; border-radius: 50%; background: var(--cc); display: grid; place-items: center; flex-shrink: 0; }
  .av svg { width: 18px; height: 18px; stroke: #fff; fill: none; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .what { flex: 1; min-width: 0; }
  .what b { display: block; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .amt { text-align: right; }
  .amt b { display: block; font-weight: 600; }
  small, p { font-size: 13px; color: var(--text-2); }
  .total { font-size: 15px; margin-bottom: 2px; }
  .total b { font-size: 24px; font-weight: 800; letter-spacing: -.02em; color: var(--ink); margin-right: 4px; }
</style>
