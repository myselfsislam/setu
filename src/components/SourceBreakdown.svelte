<script lang="ts">
  // design-system 6.7 "Where it sits". Parts come from netWorth().bySource, so they sum to the hero by construction (NW-2).
  import { gbp, inrCompact, priv } from '$lib/format';
  import type { NetWorth } from '$lib/types';
  export let nw: NetWorth;

  $: parts = [
    { k: 'indmoney', label: 'INDmoney', v: nw.bySource.indmoney, c: 'var(--series-indmoney)' },
    { k: 'isa', label: 'ISAs', v: nw.bySource.isa, c: 'var(--series-isa)' },
    { k: 'other', label: 'Other', v: nw.bySource.other, c: 'var(--series-other)' },
  ];
  const pct = (v: number) => priv(String(nw.gbp > 0 ? Math.round((v / nw.gbp) * 100) : 0));
  $: aria = parts.map(p => `${p.label} ${pct(p.v)}%`).join(', ');
</script>

<section class="card sec" aria-labelledby="where-title">
  <h2 class="sec-title" id="where-title">Where it sits</h2>
  <div class="bar" role="img" aria-label={aria}>
    {#each parts as p (p.k)}{#if p.v > 0}<span style="flex-grow:{p.v};background:{p.c}"></span>{/if}{/each}
  </div>
  <ul class="legend">
    {#each parts as p (p.k)}
      <li>
        <span class="sw" style="background:{p.c}" aria-hidden="true"></span>
        <span class="nm">{p.label}</span>
        <span class="vals"><span data-testid={'src-' + p.k}>{gbp(p.v)}</span><small>{inrCompact(p.v * nw.fx)}</small></span>
        <span class="pc">{pct(p.v)}%</span>
      </li>
    {/each}
  </ul>
  <p class="tot">India {gbp(nw.byCountry.in)} · UK {gbp(nw.byCountry.uk)} · Total {gbp(nw.gbp)}</p>
</section>

<style>
  .sec { padding: 16px 18px; margin-bottom: 12px; }
  .sec-title { font-size: 15px; font-weight: 700; margin-bottom: 10px; }
  .bar { display: flex; gap: 2px; height: 8px; border-radius: 4px; overflow: hidden; background: var(--rule); }
  .bar span { flex-basis: 0; min-width: 2px; }
  .legend { list-style: none; margin-top: 12px; }
  .legend li { display: grid; grid-template-columns: 10px 1fr auto 44px; gap: 10px; align-items: center; padding: 6px 0; font-size: 14px; }
  .sw { width: 10px; height: 10px; border-radius: 3px; }
  .vals { text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; }
  .vals small { display: block; font-weight: 400; font-size: 12px; color: var(--text-2); }
  .pc { text-align: right; color: var(--text-2); font-size: 13px; font-variant-numeric: tabular-nums; }
  .tot { font-size: var(--fs-meta); color: var(--text-2); margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--rule); }
  @media (min-width: 1024px) { .sec { padding: 24px; margin-bottom: 0; } .sec-title { font-size: var(--fs-h2-d); } }
</style>
