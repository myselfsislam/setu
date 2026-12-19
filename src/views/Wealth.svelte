<script lang="ts">
  import { onMount } from 'svelte';
  import { appState, fxMeta, fxRate, undo } from '$lib/store';
  import { gbp, inrCompact } from '$lib/format';
  import { netWorth } from '$lib/wealth/networth';
  import { isIsa } from '$lib/wealth/isa';
  import { londonToday } from '$lib/wealth/taxYear';
  import { prefetchSheets } from '$lib/lazy';
  import NetWorthHero from '../components/NetWorthHero.svelte';
  import SourceBreakdown from '../components/SourceBreakdown.svelte';
  import IsaCard from '../components/IsaCard.svelte';
  import IndmoneyCard from '../components/IndmoneyCard.svelte';
  import LazySheetHost from '../components/LazySheetHost.svelte';
  import Toast from '../components/Toast.svelte';
  import type { Holding, SheetKind, SheetPayload, SheetResult, SplitPlan, UndoToken } from '$lib/types';

  // ── Recorded investments (read-only; shared with the legacy app) ──────────
  const TYPE_LABEL: Record<string, Record<string, string>> = {
    uk: { isa: 'Stocks & shares ISA', cashisa: 'Cash ISA', pension: 'Workplace pension', sipp: 'Personal pension (SIPP)',
          savings: 'Savings account', pb: 'Premium Bonds', shares: 'Shares or funds', other: 'Other' },
    in: { mf: 'Mutual funds / SIPs', epf: 'EPF', ppf: 'PPF', fd: 'Fixed deposit (NRE/NRO)', shares: 'Shares',
          nps: 'NPS', gold: 'Gold', other: 'Other' },
  };

  $: H = (Array.isArray($appState.holdings) ? $appState.holdings : [])
    .filter((h): h is Holding => !!h && typeof h === 'object')
    .map(h => ({ ...h, cty: (h.cty === 'in' ? 'in' : 'uk') as 'in' | 'uk', value: +h.value || 0, paid: +h.paid || 0 }));
  $: inH = H.filter(h => h.cty === 'in').sort((a, b) => b.value - a.value);
  $: ukH = H.filter(h => h.cty === 'uk').sort((a, b) => b.value - a.value);
  $: inVal = inH.reduce((t, h) => t + h.value, 0);
  $: inPaid = inH.reduce((t, h) => t + h.paid, 0);
  $: ukVal = ukH.reduce((t, h) => t + h.value, 0);
  $: ukPaid = ukH.reduce((t, h) => t + h.paid, 0);
  $: fx = $fxRate || 1;
  $: totalGbp = ukVal + inVal / fx;
  $: gainGbp = (ukVal - ukPaid) + (inVal - inPaid) / fx;
  $: paidGbp = ukPaid + inPaid / fx;
  // Every total shown comes from netWorth() (NW-4); same formula as totalGbp above (NW-3).
  $: nw = netWorth(H, fx);
  const today = londonToday(new Date());

  // Groups (design-system §9): ISAs and INDmoney rows get their own cards; the rest stay in the existing lists.
  $: grouped = H.some(h => isIsa(h) || h.src === 'indmoney');
  $: otherIn = inH.filter(h => h.src !== 'indmoney');
  $: otherUk = ukH.filter(h => !isIsa(h));

  // Lazy sheets (ADR-006): the host loads IsaSheet / ImportSheet on demand; prefetched on idle after first render.
  let sheet: { kind: SheetKind; title: string; payload: SheetPayload } | null = null;
  let toast: { message: string; token?: UndoToken; undone?: boolean } | null = null;
  const openIsa = (id?: string, focus?: 'paid') =>
    (sheet = { kind: 'isa', title: id ? 'Edit ISA' : 'Add an ISA', payload: { id, focus } });
  const openImport = (file?: File) => (sheet = { kind: 'import', title: 'Import from INDmoney', payload: { file } });
  function closeSheet(r?: SheetResult) {
    sheet = null;
    if (r?.message) toast = { message: r.message, token: r.token };
  }
  function undoLast() {
    if (!toast?.token) return;
    const r = undo(toast.token);
    toast = { message: r.ok ? 'Undone.' : r.reason === 'changed' ? "Can't undo: your data changed since." : "Couldn't undo: storage is full." };
  }
  onMount(prefetchSheets);

  function gainTxt(v: number, paid: number, money: (n: number) => string) {
    if (!(paid > 0)) return '';
    const g = v - paid;
    return `${g >= 0 ? '+' : '−'}${money(Math.abs(g))} (${g >= 0 ? '+' : '−'}${Math.abs((g / paid) * 100).toFixed(1)}%)`;
  }
  const typeOf = (h: Holding) => TYPE_LABEL[h.cty]?.[h.type] ?? 'Investment';

  // ── Monthly investment split (ported from the "Monthly investment split" plan) ──
  const FUNDS = [
    { g: 'India: retirement', n: 'Navi Nifty 50 Index Fund Direct', d: 'INDmoney' },
    { n: 'HDFC Flexi Cap Fund Direct', d: 'INDmoney' },
    { n: 'Motilal Oswal Midcap Fund', d: 'INDmoney (existing)' },
    { n: 'Quant Small Cap Fund', d: 'INDmoney (existing)' },
    { g: 'UK: goal pots', n: 'Sister’s wedding', d: 'Plum Cash ISA (about £180 a month)' },
    { n: 'House down payment', d: 'Plum Stocks & Shares ISA: Growth ESG fund' },
  ];
  const PHASES = [[31, 15, 14, 8, 15, 17], [46, 15, 14, 8, 0, 17], [63, 15, 14, 8, 0, 0]];
  const PHASE_LABEL = [
    'Now: wedding and house pots running',
    'Wedding paid: money moves to Nifty 50',
    'House decided or dropped: all in India funds',
  ];

  function defaults(): SplitPlan {
    return { amt: 150000, cur: 'inr', rate: 0, phase: 0, pct: PHASES[0].slice(), ret: 10, step: 0, years: 12,
             start: null, redirect: true, view: 'y' };
  }
  function loadPlan(): SplitPlan {
    const s = $appState.split;
    const d = defaults();
    if (!s) return d;
    return { ...d, ...s, pct: Array.isArray(s.pct) && s.pct.length === 6 ? s.pct.slice() : d.pct };
  }
  let P: SplitPlan = loadPlan();
  let lastSaved = JSON.stringify(P);
  // Persist whenever the plan changes (covers bind:value inputs too)
  $: {
    const js = JSON.stringify(P);
    if (js !== lastSaved) { lastSaved = js; appState.patch(s => { s.split = JSON.parse(js); }); }
  }
  function save() { P = P; }

  $: rate = P.rate > 0 ? P.rate : fx;
  $: totalInr = P.cur === 'inr' ? (+P.amt || 0) : (+P.amt || 0) * rate;
  $: pctSum = P.pct.reduce((a, b) => a + (+b || 0), 0);
  $: out = (() => {
    const o = P.pct.map(p => (pctSum > 0 ? Math.round((totalInr * (+p || 0)) / pctSum / 100) * 100 : 0));
    o[0] += Math.round(totalInr / 100) * 100 - o.reduce((a, b) => a + b, 0);
    return o;
  })();
  $: outTot = out.reduce((a, b) => a + b, 0);

  function setCur(c: 'inr' | 'gbp') {
    if (c === P.cur) return;
    P.amt = c === 'gbp' ? Math.round(P.amt / rate) : Math.round(P.amt * rate);
    P.cur = c; save();
  }
  function setPhase(i: number) { P.phase = i; P.pct = PHASES[i].slice(); save(); }
  function resetShares() { P.pct = PHASES[P.phase].slice(); save(); }

  const fmt = (n: number) => Math.round(n).toLocaleString('en-IN');
  const cr = (x: number) => (x >= 1e7 ? '₹' + (x / 1e7).toFixed(2) + 'Cr' : '₹' + (x / 1e5).toFixed(1) + 'L');

  // Projection — India funds only; starting corpus defaults to recorded India holdings
  $: startInr = P.start != null ? P.start : inVal;
  $: startLakh = Math.round((startInr / 1e5) * 10) / 10;
  function onStart(e: Event) {
    const v = parseFloat((e.target as HTMLInputElement).value);
    P.start = isNaN(v) ? null : v * 1e5; save();
  }
  function useRecorded() { P.start = null; save(); }

  $: rows = (() => {
    const r = Math.pow(1 + (+P.ret || 0) / 100, 1 / 12) - 1, st = (+P.step || 0) / 100;
    const yrs = Math.min(Math.max(Math.floor(+P.years) || 1, 1), 30);
    const base = out[0] + out[1] + out[2] + out[3], wed = out[4], hou = out[5];
    let v = startInr, inv = startInr;
    const res: { m: number; s: number; inv: number; v: number; net: number }[] = [];
    for (let m = 1; m <= yrs * 12; m++) {
      const f = Math.pow(1 + st, Math.floor((m - 1) / 12));
      const s = (base + (P.redirect && m > 42 ? wed : 0) + (P.redirect && m > 90 ? hou : 0)) * f;
      v = v * (1 + r) + s; inv += s;
      if (P.view === 'm' || m % 12 === 0) res.push({ m, s, inv, v, net: v - 0.125 * Math.max(v - inv - 125000, 0) });
    }
    return res;
  })();
</script>

<main class="wealth" id="main" tabindex="-1">
  <header class="page-header">
    <h1 class="page-title">Wealth</h1>
    <div class="head-acts">
      <button class="btn btn-primary btn-sm" type="button" on:click={() => openImport()}>Import from INDmoney</button>
      <button class="btn btn-tonal btn-sm" type="button" on:click={() => openIsa()}>Add an ISA</button>
    </div>
  </header>

  <div class="wg">
  <div class="g-hero"><NetWorthHero {nw} fx={$fxMeta} {paidGbp} {gainGbp} /></div>

  {#if H.length === 0}
  <section class="card sec g-empty">
    <h2 class="sec-title">See everything you own, in £ and ₹</h2>
    <p class="muted">Import your INDmoney holdings and add your ISAs. It takes about five minutes.</p>
    <a href="/setu/legacy.html" class="btn btn-ghost btn-sm" target="_self">Add other investments →</a>
  </section>
  {/if}

  <div class="wealth-side">
    {#if H.length}<SourceBreakdown {nw} />{/if}
    <IsaCard holdings={H} {today} onAdd={() => openIsa()} onEdit={openIsa} />
  </div>

  <div class="g-ind"><IndmoneyCard holdings={H} {fx} {today} onImport={() => openImport()} /></div>

  {#if H.length}
    {#each [{ t: grouped ? 'Other in India' : 'In India', L: grouped ? otherIn : inH, money: inrCompact, c: 'g-oin' },
            { t: grouped ? 'Other in the UK' : 'In the UK', L: grouped ? otherUk : ukH, money: gbp, c: 'g-ouk' }] as grp}
      {#if grp.L.length}
      <section class="card sec {grp.c}">
        <h2 class="sec-title">{grp.t}</h2>
        <ul class="hlist">
          {#each grp.L as h (h.id)}
          <li>
            <div class="min-w-0">
              <div class="hname truncate">{h.name || typeOf(h)}</div>
              <div class="htype">{typeOf(h)}</div>
            </div>
            <div class="hright">
              <div class="hval">{grp.money(h.value)}</div>
              {#if h.paid > 0}
              <div class="hgain" class:neg={h.value < h.paid}>{gainTxt(h.value, h.paid, grp.money)}</div>
              {/if}
            </div>
          </li>
          {/each}
        </ul>
      </section>
      {/if}
    {/each}
    <p class="foot g-foot">Values as last saved. Live fund prices refresh when you open the full app.
      <a href="/setu/legacy.html" target="_self">Edit investments →</a></p>
  {/if}

  <!-- ===== Monthly investment split ===== -->
  <section class="card sec g-split">
    <h2 class="sec-title">Monthly investment split</h2>
    <p class="muted">Enter what you can invest this month. The table shows the amount for each fund.</p>

    <div class="grid">
      <div class="full">
        <span class="lbl">Amount is in</span>
        <div class="seg" role="group" aria-label="Currency">
          <button aria-pressed={P.cur === 'inr'} on:click={() => setCur('inr')}>₹ Rupees</button>
          <button aria-pressed={P.cur === 'gbp'} on:click={() => setCur('gbp')}>£ Pounds</button>
        </div>
      </div>
      <label class="fld">
        <span class="lbl">Total this month ({P.cur === 'inr' ? '₹' : '£'})</span>
        <input type="number" inputmode="decimal" min="0" step={P.cur === 'inr' ? 1000 : 10}
               bind:value={P.amt} />
      </label>
      <label class="fld">
        <span class="lbl">Rate (₹ per £1)</span>
        <input type="number" inputmode="decimal" min="0" step="0.1" placeholder={fx.toFixed(1) + ' (live)'}
               value={P.rate > 0 ? P.rate : ''}
               on:input={e => { P.rate = parseFloat(e.currentTarget.value) || 0; save(); }} />
      </label>
      <label class="fld full">
        <span class="lbl">Where you are in the plan</span>
        <select value={P.phase} on:change={e => setPhase(+e.currentTarget.value)}>
          {#each PHASE_LABEL as l, i}<option value={i}>{l}</option>{/each}
        </select>
      </label>
    </div>

    <div class="wrap">
      <table class="tbl">
        <thead><tr><th>Fund</th><th>Share %</th><th>₹</th><th>£</th></tr></thead>
        <tbody>
          {#each FUNDS as f, i}
            {#if f.g}<tr class="group"><td colspan="4">{f.g}</td></tr>{/if}
            <tr>
              <td>{f.n}<small>{f.d}</small></td>
              <td><input class="pct" type="number" inputmode="decimal" min="0" max="100" step="1"
                         aria-label={'Share of ' + f.n} bind:value={P.pct[i]} /></td>
              <td>{fmt(out[i])}</td>
              <td>{rate > 0 ? '£' + fmt(out[i] / rate) : '–'}</td>
            </tr>
          {/each}
        </tbody>
        <tfoot><tr><td>Total</td><td>{pctSum}%</td><td>₹{fmt(outTot)}</td><td>{rate > 0 ? '£' + fmt(outTot / rate) : '–'}</td></tr></tfoot>
      </table>
    </div>
    {#if pctSum !== 100}<p class="warn">Shares add up to {pctSum}%, so amounts are scaled to fit 100%.</p>{/if}
    <button class="btn btn-soft btn-sm" style="margin-top:10px" on:click={resetShares}>Reset shares for this stage</button>

    <p class="note">Raise your monthly total by at least 5% every year, and invest on the same day each month.</p>
    <p class="note">Rounded to the nearest ₹100, with any remainder added to the Nifty 50 fund. Check each fund accepts NRI investors at checkout. This is a planning aid, not financial advice.</p>
  </section>

  <!-- ===== Projection ===== -->
  <section class="card sec g-corpus">
    <h2 class="sec-title">Month-by-month corpus</h2>
    <p class="muted">Projects only the four India funds, using the amounts above, starting from your India investments.</p>
    <div class="grid">
      <label class="fld"><span class="lbl">Expected return per year (%)</span>
        <input type="number" inputmode="decimal" step="0.5" bind:value={P.ret} /></label>
      <label class="fld"><span class="lbl">Yearly step-up (%)</span>
        <input type="number" inputmode="decimal" step="1" bind:value={P.step} /></label>
      <label class="fld"><span class="lbl">Years to project</span>
        <input type="number" inputmode="numeric" min="1" max="30" bind:value={P.years} /></label>
      <label class="fld"><span class="lbl">Existing India funds (₹ lakh)</span>
        <input type="number" inputmode="decimal" step="0.5" value={startLakh} on:input={onStart} /></label>
      <div class="full start-src">
        {#if P.start == null}
          Using your recorded India investments ({inrCompact(inVal)}).
        {:else}
          Custom amount. <button class="linkbtn" on:click={useRecorded}>Use recorded India investments ({inrCompact(inVal)})</button>
        {/if}
      </div>
      <label class="fld full"><span class="lbl">Show</span>
        <select bind:value={P.view}>
          <option value="m">Every month</option><option value="y">Year-end only</option>
        </select></label>
    </div>
    <label class="chk"><input type="checkbox" bind:checked={P.redirect} />
      <span>Move the wedding amount to India after month 42 and the house amount after month 90</span></label>

    <div class="scroll">
      <table class="tbl">
        <thead><tr><th>Month</th><th>Added (₹)</th><th>Invested</th><th>Corpus</th><th>After tax</th></tr></thead>
        <tbody>
          {#each rows as r (r.m)}
          <tr><td>{r.m}{#if r.m % 12 === 0} <small class="inl">(yr {r.m / 12})</small>{/if}</td>
              <td>{fmt(r.s)}</td><td>{cr(r.inv)}</td><td>{cr(r.v)}</td><td>{cr(r.net)}</td></tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="note">After tax assumes you sell everything that month as an Indian resident: 12.5% on gains above ₹1.25L. UK tax is not included. Returns are not guaranteed.</p>
  </section>

  </div>

  <div style="height: calc(var(--nav-h) + var(--safe-b) + 24px)"></div>
</main>

{#if sheet}
  <LazySheetHost kind={sheet.kind} title={sheet.title} payload={sheet.payload} onClose={closeSheet} />
{/if}
{#if toast}
  <Toast message={toast.message} action={toast.token ? 'Undo' : null} testid="toast-undo" onAction={undoLast} onDismiss={() => (toast = null)} />
{/if}

<style>
  .wealth { flex: 1; max-width: 560px; margin: 0 auto; width: 100%; padding: 0 12px; }
  .page-header { padding: 20px 4px 10px; }
  .page-title { font-size: 22px; font-weight: 800; letter-spacing: -.02em; }

  .sec { padding: 16px 18px; margin-bottom: 12px; }
  .sec-title { font-size: 15px; font-weight: 700; margin-bottom: 4px; }
  .muted { font-size: 13px; color: var(--soft); margin-bottom: 12px; }

  .hlist { list-style: none; }
  .hlist li { display: flex; justify-content: space-between; gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--rule); }
  .hlist li:last-child { border-bottom: none; }
  .hname { font-weight: 600; font-size: 14px; }
  .htype { font-size: 12px; color: var(--soft); }
  .hright { text-align: right; flex-shrink: 0; }
  .hval { font-weight: 700; font-size: 14px; }
  .hgain { font-size: 12px; color: var(--mint); }
  .hgain.neg { color: var(--rani); }
  .foot { font-size: 12px; color: var(--faint); margin: -4px 6px 14px; }
  .foot a { color: var(--indigo); font-weight: 600; text-decoration: none; }

  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px; }
  .full { grid-column: 1 / -1; }
  .fld { display: flex; flex-direction: column; gap: 6px; }
  .lbl { display: block; font-size: 12px; font-weight: 600; color: var(--soft); margin-bottom: 0; }
  .full > .lbl { margin-bottom: 6px; }
  .sec input, .sec select {
    width: 100%; padding: 10px 12px; border: 1.5px solid var(--rule); border-radius: var(--r-sm);
    background: var(--bg); color: var(--ink); font: inherit; font-size: 15px; font-variant-numeric: tabular-nums;
  }
  .sec input:focus, .sec select:focus { outline: none; border-color: var(--indigo); }
  .seg { display: flex; gap: 6px; }
  .seg button { flex: 1; padding: 9px; border: 1.5px solid var(--rule); background: var(--bg); border-radius: var(--r-sm); font-weight: 500; }
  .seg button[aria-pressed='true'] { background: var(--indigo); border-color: var(--indigo); color: #fff; font-weight: 600; }

  .wrap { overflow-x: auto; }
  .tbl { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; min-width: 420px; font-size: 14px; }
  .tbl th { font-weight: 500; font-size: 12px; color: var(--soft); text-align: right; padding: 6px; border-bottom: 1px solid var(--rule); }
  .tbl td { padding: 9px 6px; border-bottom: 1px solid var(--rule); text-align: right; vertical-align: middle; }
  .tbl th:first-child, .tbl td:first-child { text-align: left; }
  .tbl td small { display: block; color: var(--soft); font-size: 11.5px; }
  .tbl td small.inl { display: inline; }
  .tbl tr.group td { background: var(--t-indigo); font-weight: 600; font-size: 12.5px; text-align: left; padding: 6px; }
  .tbl tfoot td { font-weight: 700; border-bottom: 0; }
  .sec input.pct { width: 64px; padding: 6px; text-align: right; }
  .scroll { max-height: 380px; overflow: auto; border: 1px solid var(--rule); border-radius: var(--r-sm); margin-top: 12px; }
  .scroll thead th { position: sticky; top: 0; background: var(--card); }

  .warn { color: var(--rani); font-size: 13px; margin-top: 8px; }
  .note { font-size: 12.5px; color: var(--soft); margin-top: 10px; }
  .start-src { font-size: 12.5px; color: var(--soft); margin-top: -4px; }
  .linkbtn { color: var(--indigo); font-weight: 600; font-size: 12.5px; padding: 0; text-align: left; }
  .chk { display: flex; gap: 8px; align-items: flex-start; font-size: 13px; color: var(--soft); }
  .sec .chk input { width: auto; margin-top: 3px; }

  @media (max-width: 360px) { .grid { grid-template-columns: 1fr; } }

  /* ── Desktop (design-system §4.3 Wealth). Nothing above this line changed for <768 except the moved hero CSS. ── */
  .head-acts { display: none; }
  .wg, .wealth-side { display: contents; }
  @media (min-width: 768px) {
    .page-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .head-acts { display: flex; gap: 8px; }
  }
  @media (min-width: 1024px) {
    .wealth { max-width: var(--page-max); padding: var(--s-8) clamp(24px, 3vw, 40px) var(--s-10); }
    .page-header { padding: 0 0 var(--s-6); }
    .page-title { font-size: var(--fs-title-d); }
    .wg { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 16px; align-items: start; }
    .wg > * { min-width: 0; margin-bottom: 0; }
    .wealth-side { display: flex; flex-direction: column; gap: 16px; grid-column: 8 / 13; grid-row: 2 / span 3; }
    .g-hero { grid-column: 1 / -1; grid-row: 1; }
    .g-empty, .g-ind { grid-column: 1 / 8; }
    .g-oin, .g-split { grid-column: 1 / 7; }
    .g-ouk, .g-corpus { grid-column: 7 / 13; }
    .g-foot { grid-column: 1 / -1; margin: 0; }
    .sec { padding: 24px; }
    .sec-title { font-size: var(--fs-h2-d); }
  }
  @media (min-width: 1280px) {
    .wg { gap: var(--gap-d); }
    .wealth-side { grid-column: 9 / 13; grid-row: 1 / span 3; }
    .g-hero { grid-column: 1 / 9; }
    .g-empty, .g-ind { grid-column: 1 / 9; }
  }
</style>
