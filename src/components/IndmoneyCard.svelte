<script lang="ts">
  // design-system §5 / 6.8 / 6.9, ux-strategy §7.3. One <table> DOM at every width; container width reveals columns.
  import { gbp, inrCompact, longDate, priv, signOf } from '$lib/format';
  import { AC_LABEL } from '$lib/wealth/holdings';
  import { hideMoney } from '$lib/store';
  import type { AssetClass, Holding } from '$lib/types';

  export let holdings: Holding[];
  export let fx: number;
  export let today: string;
  export let onImport: () => void;

  const CLASSES = (Object.keys(AC_LABEL) as AssetClass[]).map(ac => ({ ac, label: AC_LABEL[ac] }));
  const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

  $: rows = holdings.filter(h => h.src === 'indmoney');
  $: total = rows.reduce((t, h) => t + (+h.value || 0), 0);
  $: asOf = rows.reduce((m, h) => (h.asOf && h.asOf > m ? h.asOf : m), '');
  $: stale = asOf ? days(asOf, today) : 0;
  $: groups = CLASSES.map(c => {
    const L = rows.filter(h => (h.ac ?? 'in_other') === c.ac).sort((x, y) => (+y.value || 0) - (+x.value || 0));
    return { ...c, L, sum: L.reduce((t, h) => t + (+h.value || 0), 0) };
  }).filter(g => g.L.length);
  let open: Record<string, boolean> = {};
  $: startOpen = rows.length <= 12;
  const isOpen = (ac: string, o: Record<string, boolean>, d: boolean) => o[ac] ?? d;
  const pct = (h: Holding) => (+h.paid > 0 ? ((+h.value - +h.paid) / +h.paid) * 100 : null);
  const sign = signOf;
  const unitsTxt = (h: Holding) => (h.units ? `${priv((+h.units).toLocaleString('en-IN'))} ${h.ac === 'in_mf' ? 'units' : 'shares'}` : '');
</script>

<section class="card sec" aria-labelledby="ind-title">
  <div class="head">
    <h2 class="sec-title" id="ind-title">INDmoney</h2>
    {#if rows.length}
      <button class="btn btn-sm" class:btn-primary={stale > 31} class:btn-tonal={stale <= 31} type="button" data-testid="ind-update" on:click={onImport}>Update from statement</button>
    {/if}
  </div>
  {#if !rows.length}
    <p class="muted">Import your holdings statement to add Indian stocks, mutual funds and US stocks.</p>
    <button class="btn btn-primary btn-sm" type="button" data-testid="ind-import" on:click={onImport}>Import from INDmoney</button>
  {:else}
    <p class="meta"><span data-testid="ind-total">{gbp(total / fx)} · {inrCompact(total)}</span>
      {#if asOf} · as of {longDate(asOf)}{#if stale > 31} <span class="stale">{stale} days old</span>{/if}{/if}</p>
    <div class="tw">
      <table>
        <caption class="vh">INDmoney holdings</caption>
        <thead><tr><th scope="col">Holding</th><th scope="col" class="c-inv">Invested</th><th scope="col" class="c-units">Units</th><th scope="col">Value</th><th scope="col">Return</th></tr></thead>
        {#each groups as g (g.ac)}
          {@const o = isOpen(g.ac, open, startOpen)}
          <tbody>
            <tr class="grp"><th scope="rowgroup">
              <button type="button" aria-expanded={o} on:click={() => (open = { ...open, [g.ac]: !o })}>
                <span class="chev" class:up={o} aria-hidden="true">▾</span>{g.label} ({g.L.length})
              </button>
            </th><td class="c-inv"></td><td class="c-units"></td><td>{inrCompact(g.sum)}</td><td></td></tr>
            {#each g.L as h (h.id)}
              {@const p = pct(h)}
              <tr hidden={!o}>
                <th scope="row" title={h.name}><span class="n">{h.name}</span>{#if unitsTxt(h)}<small class="u">{unitsTxt(h)}</small>{/if}</th>
                <td class="c-inv">{inrCompact(+h.paid || 0)}</td>
                <td class="c-units">{h.units ? priv((+h.units).toLocaleString('en-IN')) : ''}</td>
                <td title={'₹' + priv(Math.round(+h.value || 0).toLocaleString('en-IN'))}>{inrCompact(+h.value || 0)}</td>
                <td class:pos={p !== null && p >= 0 && !$hideMoney} class:neg={p !== null && p < 0 && !$hideMoney}>
                  {#if p !== null}<span class="amt">{priv(sign(p) + inrCompact(Math.abs(+h.value - +h.paid)))} </span>{priv(sign(p) + Math.abs(p).toFixed(1) + '%')}{/if}
                </td>
              </tr>
            {/each}
          </tbody>
        {/each}
      </table>
    </div>
  {/if}
</section>

<style>
  .sec { padding: 16px 18px; margin-bottom: 12px; }
  .head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .sec-title { font-size: 15px; font-weight: 700; }
  .muted { font-size: 13px; color: var(--text-2); margin: 6px 0 12px; }
  .meta { font-size: var(--fs-meta); color: var(--text-2); margin: 4px 0 10px; font-variant-numeric: tabular-nums; }
  .stale { color: var(--warn-ink); font-weight: 600; }
  .tw { container-type: inline-size; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 13px; font-variant-numeric: tabular-nums; }
  thead th { font-size: var(--fs-meta); font-weight: 500; color: var(--text-2); text-align: right; padding: 6px 4px; border-bottom: 1px solid var(--rule); }
  thead th:first-child { text-align: left; width: 50%; }
  td { text-align: right; white-space: nowrap; padding: 8px 4px; border-bottom: 1px solid var(--rule); }
  th[scope='row'] { text-align: left; font-weight: 600; padding: 8px 4px; border-bottom: 1px solid var(--rule); overflow: hidden; }
  .n { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .u { display: block; font-weight: 400; font-size: 12px; color: var(--text-2); }
  .grp :is(th, td) { background: var(--row-group); font-weight: 600; }
  .grp th { padding: 0; }
  .grp button { display: flex; width: 100%; align-items: center; gap: 6px; padding: 8px 4px; font-weight: 600; font-size: 13px; text-align: left; }
  .grp button:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
  .chev { display: inline-block; transition: transform var(--dur-2) var(--ease-std); transform: rotate(-90deg); }
  .chev.up { transform: none; }
  .pos { color: var(--pos-ink); }
  .neg { color: var(--neg-ink); }
  .c-inv, .c-units, .amt { display: none; }
  @container (min-width: 420px) { .amt { display: block; } }
  @container (min-width: 520px) { .c-inv { display: table-cell; } thead th:first-child { width: 40%; } }
  @container (min-width: 680px) { .c-units { display: table-cell; } .u { display: none; } }
  @media (min-width: 768px) { table { font-size: var(--fs-table); } }
  @media (min-width: 1024px) { .sec { padding: 24px; margin-bottom: 0; } .sec-title { font-size: var(--fs-h2-d); } }
  @media (prefers-reduced-motion: reduce) { .chev { transition: none; } }
</style>
