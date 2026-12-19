<script lang="ts">
  // design-system 6.6. Every figure comes from netWorth() (NW-4); this component does no arithmetic beyond display.
  import { gbp, inrCompact, shortDate } from '$lib/format';
  import type { FxMeta, NetWorth } from '$lib/types';

  export let nw: NetWorth;
  export let fx: FxMeta;
  export let paidGbp = 0;
  export let gainGbp = 0;

  let showIncluded = false;
  $: rateTxt = fx.source === 'default'
    ? `£1 = ₹${Math.round(nw.fx)} · default rate, offline`
    : `£1 = ₹${+nw.fx.toFixed(2)}${fx.at ? (fx.source === 'cache' ? ' · rate from ' : ' · ') + shortDate(fx.at) : ''}`;
</script>

<section class="hero" aria-label="Net worth">
  <div class="hero-top">
    <div class="hero-label">Net worth</div>
    <button class="inc" type="button" aria-expanded={showIncluded} on:click={() => (showIncluded = !showIncluded)}>What's included</button>
  </div>
  {#if showIncluded}
    <p class="inc-body">Everything you've recorded in Setu: INDmoney, ISAs and other investments. Your bank balance (on Home) and any debts aren't included.</p>
  {/if}
  <div class="bridge">
    <span class="big" data-testid="nw-gbp">{gbp(nw.gbp)}</span>
    <span class="rate" data-testid="nw-rate">{rateTxt}</span>
    <span class="hero-inr" data-testid="nw-inr">{inrCompact(nw.inr)}</span>
  </div>
  {#if paidGbp > 0}
    <p class="hero-sub">Put in {gbp(paidGbp)} · {gainGbp >= 0 ? 'grown' : 'down'} {gbp(Math.abs(gainGbp))}</p>
  {/if}
  <div class="split2">
    <div><div class="hl">India</div><div class="hv" data-testid="cty-in">{inrCompact(nw.inValInr)}</div><div class="hs">{gbp(nw.byCountry.in)}</div></div>
    <div><div class="hl">UK</div><div class="hv" data-testid="cty-uk">{gbp(nw.ukValGbp)}</div><div class="hs">{inrCompact(nw.ukValGbp * nw.fx)}</div></div>
  </div>
</section>

<style>
  .hero { background: var(--hero-bg); color: var(--hero-ink); border-radius: var(--r-xl); padding: 22px; margin-bottom: 12px; container-type: inline-size; }
  .hero-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; }
  .hero-label { font-size: 13px; font-weight: 500; color: var(--hero-soft-strong); }
  .inc { font-size: 12px; color: var(--hero-soft-strong); text-decoration: underline; text-underline-offset: 3px; }
  .inc:focus-visible { outline: 2px solid var(--focus-on-hero); outline-offset: 2px; }
  .inc-body { font-size: 12.5px; color: var(--hero-soft-strong); margin-bottom: 8px; max-width: var(--measure); }
  .bridge { display: flex; align-items: baseline; gap: 4px 10px; flex-wrap: wrap; }
  .big { font-size: clamp(30px, 8vw, 40px); font-weight: 800; letter-spacing: -.03em; line-height: 1; font-variant-numeric: tabular-nums; }
  .rate { order: 3; flex-basis: 100%; font-size: 12.5px; color: var(--hero-soft-strong); }
  .hero-inr { font-size: 15px; color: var(--hero-soft-strong); font-variant-numeric: tabular-nums; }
  .hero-sub { font-size: 13px; color: var(--hero-soft-strong); margin-top: 6px; }
  .split2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 16px; padding-top: 14px; border-top: 1px solid rgba(255,255,255,.12); }
  .hl { font-size: 11px; color: var(--hero-soft-strong); font-weight: 500; }
  .hv { font-size: 16px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .hs { font-size: 12px; color: var(--hero-soft-strong); font-variant-numeric: tabular-nums; }

  /* The bridge (design-system §1): £ ── rate ── ₹ on one line once the hero is wide enough. */
  @container (min-width: 540px) {
    .bridge { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 16px; }
    .big, .hero-inr { font-size: var(--fs-bridge); font-weight: 800; letter-spacing: -.03em; color: var(--hero-ink); line-height: 1; }
    .rate { order: 0; flex-basis: auto; text-align: center; border-top: 1px dashed rgba(255,255,255,.35); padding-top: 6px; }
    .hero-inr { order: 0; }
  }
  @media (min-width: 1024px) { .hero { padding: 28px 32px; margin-bottom: 0; } }
</style>
