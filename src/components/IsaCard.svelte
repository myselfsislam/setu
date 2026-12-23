<script lang="ts">
  // design-system 6.16 / 6.17, ux-strategy §7.5. Read path only (isaAllowance, isaReturn): the writers live in the lazy
  // IsaSheet. ISAs with a live price (src etf/stk) open in HoldingSheet, never in IsaSheet (ADR-005 rule 5).
  import { gbp, longDate, priv, signOf } from '$lib/format';
  import { isaAllowance, isaReturn, isIsa, isLinked } from '$lib/wealth/isa';
  import { hideMoney } from '$lib/store';
  import type { Holding } from '$lib/types';

  export let holdings: Holding[];
  export let today: string;
  export let onAdd: () => void;
  export let onEdit: (id: string, focus?: 'paid') => void;
  export let onLive: (h: Holding) => void;

  $: a = isaAllowance(holdings, today);
  $: isas = holdings.filter(isIsa).sort((x, y) => (+y.value || 0) - (+x.value || 0));
  $: cap = a.rules.overall;
  $: label = a.year.label.replace('-', '–');
  $: w = (n: number) => `${Math.min(100, cap > 0 ? (n / cap) * 100 : 0)}%`;
  $: near = a.over === 0 && cap > 0 && a.used / cap >= 0.9;

  function retTxt(h: Holding): string | null {
    const r = isaReturn(h);
    if (!r) return null;
    const s = signOf(r.gain), g = s + gbp(Math.abs(r.gain));
    return h.type === 'cashisa' ? 'interest ' + priv(g) : priv(`${g} (${s}${Math.abs(r.pct).toFixed(1)}%)`);
  }
  const typeLabel = (h: Holding) => (h.type === 'cashisa' ? 'Cash ISA' : 'Stocks & Shares ISA');
  const nameOf = (h: Holding) => h.provider || h.name || typeLabel(h);
</script>

<section class="card sec" aria-labelledby="isa-title">
  <h2 class="sec-title" id="isa-title">ISA allowance {label}</h2>

  {#if a.over > 0}
    <p class="left over" data-testid="isa-over">⚠ {gbp(a.over)} over this year's {gbp(cap)} allowance. Your ISA provider can help you correct it.</p>
  {:else}
    <p class="left" class:near data-testid="isa-left">{gbp(a.left)} left until {longDate(a.year.end)}</p>
  {/if}

  <div class="meter" role="meter" aria-valuemin="0" aria-valuemax={cap} aria-valuenow={$hideMoney ? 0 : Math.min(a.used, cap)}
       aria-valuetext={`${gbp(a.used)} of ${gbp(cap)} used, ${gbp(a.left)} left`}>
    <span class="sns" style="width:{w(a.usedSns)}"></span>
    <span class="cash" style="width:{w(Math.max(0, Math.min(a.usedCash, cap - a.usedSns)))}"></span>
  </div>
  <p class="legend"><span data-testid="isa-used">{gbp(a.used)}</span> used · S&amp;S {gbp(a.usedSns)} · Cash {gbp(a.usedCash)}<br>Payments count, not balances. Open an ISA to add one.</p>
  {#if !a.rules.confirmed}
    <p class="note">ISA rules for {label} aren't confirmed yet, so Setu is using {gbp(cap)}.</p>
  {/if}

  {#if isas.length}
    <ul class="rows">
      {#each isas as h (h.id)}
        {@const r = retTxt(h)}
        <li>
          {#if isLinked(h)}
            <button class="row" type="button" on:click={() => onLive(h)}>
              <span class="nm"><span class="t">{nameOf(h)}</span><small>{typeLabel(h)} · live price</small></span>
              <span class="v">{gbp(+h.value || 0)}{#if r}<small data-testid="isa-return">{r}</small>{/if}</span>
              <span class="chev" aria-hidden="true">›</span>
            </button>
          {:else}
            <button class="row" type="button" on:click={() => onEdit(h.id, r ? undefined : 'paid')}>
              <span class="nm"><span class="t"><span class="vh">Edit </span>{nameOf(h)}</span>
                <small>{typeLabel(h)}{#if h.type === 'cashisa' && typeof h.aer === 'number'} · {priv(h.aer + '%')} AER{/if}</small></span>
              <span class="v">{gbp(+h.value || 0)}
                {#if r}<small data-testid="isa-return">{r}</small>
                {:else}<small class="none" data-testid="isa-return-none">Add total paid in to see your return</small>{/if}
              </span>
              <span class="chev" aria-hidden="true">›</span>
            </button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  <button class="btn btn-tonal btn-sm add" type="button" data-testid="isa-add" on:click={onAdd}>+ Add an ISA</button>
</section>

<style>
  .sec { padding: 16px 18px; margin-bottom: 12px; }
  .sec-title { font-size: 15px; font-weight: 700; margin-bottom: 6px; }
  .left { font-size: 17px; font-weight: 700; margin-bottom: 10px; font-variant-numeric: tabular-nums; }
  .left.near { color: var(--warn-ink); }
  .left.over { color: var(--neg-ink); font-size: 14px; }
  .meter { display: flex; height: 8px; border-radius: 4px; overflow: hidden; background: var(--meter-track); }
  .meter .sns { background: var(--meter-sns); }
  .meter .cash { background: var(--meter-cash); }
  .legend { font-size: var(--fs-meta); color: var(--text-2); margin-top: 8px; font-variant-numeric: tabular-nums; }
  .note { font-size: var(--fs-meta); color: var(--warn-ink); margin-top: 6px; }
  .rows { list-style: none; margin-top: 10px; }
  .rows li { border-top: 1px solid var(--rule); }
  .row { display: flex; width: 100%; align-items: center; gap: 10px; padding: 10px 0; text-align: left; }
  button.row:hover { background: var(--bg); }
  button.row:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: var(--r-sm); }
  .nm { flex: 1; min-width: 0; }
  .t { display: block; font-weight: 600; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  small { display: block; font-size: 12px; color: var(--text-2); }
  .v { text-align: right; font-weight: 700; font-size: 14px; font-variant-numeric: tabular-nums; }
  .v small { font-weight: 500; color: var(--pos-ink); }
  .v small.none { color: var(--text-2); max-width: 160px; }
  .chev { color: var(--text-2); font-size: 18px; }
  .add { margin-top: 12px; }
  @media (min-width: 1024px) { .sec { padding: 24px; margin-bottom: 0; } .sec-title { font-size: var(--fs-h2-d); } }
</style>
