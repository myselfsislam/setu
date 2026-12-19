<script lang="ts">
  // LAZY chunk (ADR-006). Add or change any investment except typed-in ISAs (IsaSheet) and INDmoney imports.
  import { appState, currentHoldings, fxRate } from '$lib/store';
  import { today } from '$lib/clock';
  import { gbp, inr, longDate, signOf } from '$lib/format';
  import { deleteHolding, newHoldingId } from '$lib/wealth/holdings';
  import { addMoney, addPurchase, addStockPrices, editHolding, GOALS, goalOf, isLive, pxKey, rateOf, RATE_DEFAULT, refreshHoldings, valueLive, type Manual, type PriceFile } from '$lib/wealth/live';
  import { priceFile, refreshPrices, searchFunds } from '$lib/wealth/prices';
  import Field from './Field.svelte';
  import type { Cty, Holding, SheetPayload, SheetResult } from '$lib/types';

  let { payload, onClose }: { payload: SheetPayload; onClose: (r?: SheetResult) => void } = $props();
  const TYPES: Record<Cty, [string, string][]> = {
    uk: [['pension', 'Workplace pension'], ['sipp', 'Personal pension (SIPP)'], ['savings', 'Savings account'], ['pb', 'Premium Bonds'], ['shares', 'Shares or funds'], ['other', 'Other']],
    in: [['epf', 'EPF'], ['ppf', 'PPF'], ['fd', 'Fixed deposit (NRE/NRO)'], ['nps', 'NPS'], ['mf', 'Mutual funds / SIPs'], ['shares', 'Shares'], ['gold', 'Gold'], ['other', 'Other']],
  };
  const KINDS = [['mf', 'Mutual fund or SIP in India', 'Live price every day'], ['stk', 'Shares in India (NSE)', '500 largest companies, live price every day'], ['in', 'EPF, PPF, fixed deposit, NPS, gold', 'You enter the value'],
    ['etf', 'Index fund or ETF in an ISA', 'Popular trackers, live price'], ['uk', 'UK pension, savings or other', 'You enter the value']];
  const num = (v: unknown) => parseFloat(String(v)) || 0, str = (v: unknown) => (v ? String(Math.round(+v * 100) / 100) : '');
  let err = $state(''), note = $state('');
  const FULL = 'Couldn’t save: storage on this device is full or blocked. Nothing has changed.';

  // svelte-ignore state_referenced_locally
  const id = payload.id, h0 = id ? currentHoldings().find(h => h.id === id) : undefined;
  const h = $derived($appState.holdings?.find(x => x?.id === id) ?? h0);
  let kind = $state('');
  const cty = $derived<Cty>(h0 ? h0.cty : kind === 'etf' || kind === 'uk' ? 'uk' : 'in'), sym = $derived(cty === 'in' ? '₹' : '£'), money = $derived(cty === 'in' ? inr : gbp);
  const live = $derived(h0 ? isLive(h0) : kind !== 'in' && kind !== 'uk');
  const L = $derived(h && isLive(h) ? valueLive(h, $appState.px, $today) : null);

  // Fields. When changing one, only what was edited is written, on top of the latest saved version.
  const start = { name: h0?.name ?? '', type: h0?.type ?? '', value: str(h0?.value), paid: str(h0?.paid), rate: h0 ? str(rateOf(h0)) : '', goal: h0 ? goalOf(h0) : '' };
  let F = $state({ ...start });
  let mode = $state<'hold' | 'lump' | 'sip'>(h0 ? 'lump' : 'hold'), amt = $state(''), paid = $state(''), qty = $state(''), price = $state(''), sip = $state(''), d = $state($today), day = $state(String(+$today.slice(8)));
  const types = $derived(TYPES[cty].some(t => t[0] === F.type) || !F.type ? TYPES[cty] : [...TYPES[cty], [F.type, F.type === 'cashisa' ? 'Cash ISA' : F.type === 'isa' ? 'Stocks & shares ISA' : F.type] as [string, string]]);

  function write(fn: (x: Holding) => Holding, message: string | null): boolean {
    err = '';
    if (!currentHoldings().some(x => x.id === id)) { err = 'This investment was removed in another tab.'; return false; }
    const r = appState.tryUpdate(s => refreshHoldings({ ...s, holdings: s.holdings!.map(x => (x?.id === id ? fn(x) : x)) }, $today));
    if (!r.ok) { err = FULL; return false; }
    if (message !== null) onClose({ message });
    return true;
  }
  function add(x: Holding, file?: PriceFile) {
    err = '';
    const r = appState.tryUpdate(s => refreshHoldings({ ...(file && x.src === 'stk' ? addStockPrices(s, x.code!, file) : s), holdings: [...(s.holdings ?? []), x] }, $today));
    if (!r.ok) { err = FULL; return; }
    onClose({ message: `Added ${x.name}` });
    if (isLive(x)) void refreshPrices();
  }

  function saveEdit() {
    const o: Manual = {}, ch = (k: keyof typeof F) => String(F[k] ?? '') !== String(start[k]);
    if (ch('name')) o.name = F.name.trim().slice(0, 60) || h0!.name;
    if (ch('goal')) o.goal = F.goal;
    if (ch('type')) o.type = F.type;
    if (ch('value')) o.value = Math.max(0, num(F.value));
    if (ch('paid')) o.paid = Math.max(0, num(F.paid));
    if (ch('rate')) o.rate = String(F.rate ?? '').trim() === '' ? '' : Math.max(0, num(F.rate));
    const more = num(amt);
    write(x => { const y = editHolding(x, o, $today); return more > 0 && !live ? addMoney(y, more, $today) : y; }, 'Saved');
  }
  function saveNew() {
    const v = num(F.value);
    if (!(v > 0)) { err = 'Enter what it’s worth today.'; return; }
    const type = F.type || TYPES[cty][0][0], base: Holding = { id: newHoldingId(), name: F.name.trim().slice(0, 40) || TYPES[cty].find(t => t[0] === type)![1], cty, type, value: 0, paid: num(F.paid) || v, hist: [], goal: F.goal || undefined, rate: String(F.rate ?? '').trim() === '' ? '' : Math.max(0, num(F.rate)) };
    add(editHolding(base, { value: v }, $today));
  }

  // Live-priced: find it, then say what is owned
  let q = $state(''), found = $state<[string, string][]>([]), pick = $state<[string, string] | null>(null), busy = $state(false), file = $state.raw<PriceFile | undefined>();
  let timer: ReturnType<typeof setTimeout> | undefined, seq = 0;
  const all = $derived<[string, string][]>(kind === 'etf' ? Object.entries(file?.prices ?? {}).filter(([, o]) => o.cur === 'GBP').map(([k, o]) => [k, o.name]) : Object.entries(file?.stocks?.s ?? {}).map(([k, o]) => [k, o.n]));
  async function choose(k: string) {
    kind = k; err = '';
    if (k === 'in' || k === 'uk') { F.type = TYPES[cty][0][0]; fillRate(); return; }
    if (k === 'mf') return;
    busy = true;
    try { file = await priceFile(); if (!all.length) err = 'Prices aren’t available right now. Try again later.'; } catch { err = 'Couldn’t load the list. Check your connection and try again.'; }
    busy = false;
    if (!err) search();   // something may have been typed while the list loaded
  }
  function search() {
    clearTimeout(timer); const t = q.trim().toLowerCase(), mine = ++seq; err = '';
    if (kind === 'etf') { found = all.filter(x => !t || x.join(' ').toLowerCase().includes(t)); return; }
    if (t.length < 2) { found = []; return; }
    if (kind === 'stk') { found = all.filter(x => x.join(' ').toLowerCase().includes(t)).slice(0, 20); return; }
    timer = setTimeout(async () => {
      busy = true;
      try {
        const r = await searchFunds(t); if (mine !== seq) return;
        // plans people usually hold come first
        const rank = (n: string) => (/direct/i.test(n) ? 0 : 2) + (/growth/i.test(n) ? 0 : 1);
        found = r.sort((a, b) => rank(a[1]) - rank(b[1])).slice(0, 20); if (!found.length) err = 'No fund found. Try fewer words.';
      } catch { if (mine === seq) err = 'Couldn’t search. Check your connection and try again.'; }
      if (mine === seq) busy = false;
    }, 350);
  }
  function take(x: [string, string]) {
    pick = x; err = '';
    F.name = kind === 'mf' ? x[1].replace(/\s*-\s*(Direct|Regular)\s*Plan.*$/i, '') : x[1].replace(/\s+(Ltd\.?|Limited)$/i, ''); F.goal = 'retire';
  }
  const latest = $derived(kind === 'stk' && pick ? file?.stocks?.s?.[pick[0]]?.l : h ? L?.last?.[1] : undefined);

  function purchase(): Parameters<typeof addPurchase>[1] | null {
    const shares = (h0?.src ?? kind) === 'stk', n = num(qty), each = num(price) || latest || 0;
    if (shares) {
      if (!(n > 0)) { err = 'Enter how many shares.'; return null; }
      if (!(each > 0)) { err = 'Enter the price you paid per share.'; return null; }
      return h0 ? { mode: 'lump', amt: n * each, units: n, d } : { mode: 'hold', amt: n * (latest || each), paid: n * each, units: n };
    }
    if (!(num(amt) > 0)) { err = 'Enter an amount.'; return null; }
    if (mode !== 'hold' && (!d || d > $today)) { err = 'Choose a date that isn’t in the future.'; return null; }
    return mode === 'hold' ? { mode, amt: num(amt), paid: num(paid), sip: num(sip), day: num(day) } : mode === 'sip' ? { mode, amt: num(amt), day: +d.slice(8), d } : { mode, amt: num(amt), d };
  }
  function buy() {
    err = ''; const o = purchase(); if (!o) return;
    if (h0) { if (write(x => addPurchase(x, o, $today, newHoldingId()), null)) { note = 'Purchase added'; amt = qty = price = ''; } return; }
    const x: Holding = { id: newHoldingId(), name: F.name.trim().slice(0, 60) || pick![1], cty, type: kind === 'mf' ? 'mf' : kind === 'stk' ? 'shares' : 'isa', src: kind, code: pick![0], tx: [], hist: [], value: 0, paid: 0, goal: F.goal };
    add(addPurchase(x, o, $today, newHoldingId()), file);
  }
  const dropTx = (t: string) => { if (write(x => ({ ...x, tx: x.tx!.filter(y => y.id !== t) }), null)) note = 'Purchase removed'; };
  const stopSip = () => { if (write(x => ({ ...x, sip: null }), null)) note = 'Monthly purchase stopped. Past ones are kept.'; };
  function remove() {
    const r = appState.commitUndoable(s => ({ ...s, holdings: deleteHolding(s.holdings ?? [], id!).holdings }));
    if (r.ok) onClose({ message: `Removed ${h0!.name}`, token: r.token }); else err = FULL;
  }
  const pct = $derived(L && L.holding.paid > 0 ? (L.holding.value / L.holding.paid - 1) * 100 : null);
  function fillRate() { const r = RATE_DEFAULT[F.type]; F.rate = r ? String(r) : ''; }
</script>

{#snippet pickOne(label: string, key: 'type' | 'goal', opts: string[][])}
  <div class="field set"><span class="field-label" aria-hidden="true">{label}</span>
    <select aria-label={label} bind:value={F[key]} onchange={() => key === 'type' && fillRate()}>{#each opts as [k, l]}<option value={k}>{l}</option>{/each}</select></div>
{/snippet}
{#snippet nameField()}
  <div class="field set"><span class="field-label" aria-hidden="true">Name</span><input aria-label="Name" type="text" maxlength="60" bind:value={F.name} placeholder="e.g. HDFC fixed deposit" /></div>
{/snippet}
{#snippet acts(label: string, go: () => void)}
  {#if err}<p class="err" role="alert">{err}</p>{/if}
  <div class="sheet-actions">
    {#if h0}<button type="button" class="btn btn-sm btn-danger-text" onclick={remove}>Remove</button>{/if}
    <button type="button" class="btn btn-ghost btn-sm" onclick={() => onClose()}>Cancel</button>
    <button type="button" class="btn btn-primary" onclick={go}>{label}</button>
  </div>
{/snippet}
{#snippet buyFields()}
  {#if (h0?.src ?? kind) === 'stk'}
    <div class="two"><Field label="Number of shares" sym="#" bind:value={qty} /><Field label={h0 ? 'Price per share' : 'Average price paid'} sym="₹" placeholder={latest ? latest.toFixed(2) : '0'} bind:value={price} /></div>
    {#if h0}<div class="field set"><span class="field-label" aria-hidden="true">Date bought</span><input aria-label="Date bought" type="date" max={$today} bind:value={d} /></div>{/if}
  {:else}
    <div class="field set"><span class="field-label" aria-hidden="true">What to add</span>
      <select aria-label="What to add" bind:value={mode}>{#if !h0}<option value="hold">I already own it</option>{/if}<option value="lump">One purchase</option><option value="sip">A monthly purchase (SIP)</option></select></div>
    <div class="two">
      <Field label={mode === 'hold' ? 'Worth today' : 'Amount'} {sym} bind:value={amt} />
      {#if mode === 'hold'}<Field label="Put in so far (optional)" {sym} bind:value={paid} />
        <Field label="Monthly SIP (optional)" {sym} bind:value={sip} /><Field label="SIP day" day=" " bind:value={day} />
      {:else}<div class="field set"><span class="field-label" aria-hidden="true">{mode === 'sip' ? 'First purchase' : 'Date bought'}</span><input aria-label={mode === 'sip' ? 'First purchase' : 'Date bought'} type="date" max={$today} bind:value={d} /></div>{/if}
    </div>
  {/if}
{/snippet}

<div class="hold">
{#if id && !h}
  <p>This investment was removed in another tab.</p>
{:else if h0 && live && h}
  <dl>
    <div><dt>Worth now</dt><dd>{money(L!.holding.value)}</dd></div>
    <div><dt>You put in</dt><dd>{money(L!.holding.paid)}</dd></div>
    <div><dt>Gain</dt><dd>{#if pct === null}–{:else}{signOf(pct)}{money(Math.abs(L!.holding.value - L!.holding.paid))}<small>{signOf(pct)}{Math.abs(pct).toFixed(1)}%</small>{/if}</dd></div>
    <div><dt>Latest price</dt><dd>{#if L!.last}{sym}{L!.last[1].toFixed(2)}<small>{longDate(L!.last[0])}</small>{:else}Not loaded yet{/if}</dd></div>
  </dl>
  {@render nameField()}
  {@render pickOne('Counts towards', 'goal', GOALS)}
  {@render acts('Save', saveEdit)}
  <h3>Add a purchase</h3>
  {@render buyFields()}
  <div class="row"><button type="button" class="btn btn-tonal btn-sm" onclick={buy}>Add purchase</button><span role="status" class="hint">{note}</span></div>
  {#if h.sip}<p class="hint">{money(h.sip.amt)} is added on day {h.sip.day} of each month. <button type="button" class="linkbtn" onclick={stopSip}>Stop</button></p>{/if}
  {#if L!.holding.tx?.length || h.hold}
  <h3>What you’ve added</h3>
  <ul>
    {#each [...(L!.holding.tx ?? [])].reverse().slice(0, 24) as t (t.id)}
    <li><span>{longDate(t.d)}{t.sip ? ' · SIP' : ''}</span><b>{money(t.amt)}</b>
      {#if t.sip && h.sip}<i></i>{:else}<button type="button" aria-label={`Remove purchase of ${money(t.amt)} on ${longDate(t.d)}`} onclick={() => dropTx(t.id!)}>×</button>{/if}</li>
    {/each}
    {#if h.hold}<li><span>Owned when tracking began, {longDate(h.hold.d)}</span><b>{money(+(h.hold.paid || h.hold.value || 0))}</b><i></i></li>{/if}
  </ul>
  {/if}
{:else if h0}
  {@render nameField()}
  {@render pickOne('Type', 'type', types)}
  <div class="two"><Field label="Worth today" {sym} bind:value={F.value} /><Field label="Put in so far" {sym} bind:value={F.paid} /></div>
  <Field label="Money added since (optional)" {sym} bind:value={amt}><span class="hint">Added to both figures above.</span></Field>
  <Field label="Grows by, % a year (optional)" sym="%" bind:value={F.rate}><span class="hint">Setu adds this between your updates. Use it for EPF, PPF and fixed deposits.</span></Field>
  {@render pickOne('Counts towards', 'goal', GOALS)}
  {@render acts('Save', saveEdit)}
{:else if !kind}
  <p class="hint">For a UK ISA you update yourself, use “Add an ISA”.</p>
  <ul class="pick">{#each KINDS as [k, t, sub]}<li><button type="button" onclick={() => choose(k)}><span>{t}<small>{sub}</small></span><i aria-hidden="true">›</i></button></li>{/each}</ul>
{:else if live && !pick}
  <div class="field set"><span class="field-label" aria-hidden="true">{kind === 'mf' ? 'Fund name' : kind === 'stk' ? 'Company or NSE symbol' : 'Fund or ETF'}</span>
    <input aria-label="Search" type="search" autocomplete="off" placeholder={kind === 'mf' ? 'e.g. Parag Parikh Flexi Cap' : kind === 'stk' ? 'e.g. Reliance or TCS' : 'e.g. All-World'} bind:value={q} oninput={search} /></div>
  {#if kind === 'mf'}<p class="hint">Pick the plan you hold, usually “Direct Plan - Growth”. What you type is sent to mfapi.in, which lists Indian funds.</p>{/if}
  <p role="status" class="hint">{busy ? 'Loading…' : ''}</p>
  {#if err}<p class="err" role="alert">{err}</p>{/if}
  <ul class="pick">{#each found as x (x[0])}<li><button type="button" onclick={() => take(x)}><span>{x[1]}<small>{kind === 'mf' ? '' : x[0]}</small></span><i aria-hidden="true">›</i></button></li>{/each}</ul>
{:else if live}
  {@render nameField()}
  {@render buyFields()}
  {@render pickOne('Counts towards', 'goal', GOALS)}
  {@render acts('Add', buy)}
{:else}
  {@render pickOne('Type', 'type', types)}
  {@render nameField()}
  <div class="two"><Field label="Worth today" {sym} bind:value={F.value} /><Field label="Put in so far (optional)" {sym} bind:value={F.paid} /></div>
  {#if cty === 'in'}<Field label="Grows by, % a year (optional)" sym="%" bind:value={F.rate}><span class="hint">Setu adds this between your updates. Use it for EPF, PPF and fixed deposits.</span></Field>{/if}
  {@render acts('Add', saveNew)}
{/if}
</div>

<style>
  .hold { display: grid; gap: 14px; }
  .hold p { margin: 0; font-size: 14px; }
  .two, dl { display: grid; grid-template-columns: 1fr 1fr; gap: 14px 12px; align-items: start; }
  @media (max-width: 360px) { .two { grid-template-columns: 1fr; } }
  dl { margin: 0; }
  dt { font-size: 13px; color: var(--text-2); }
  dd { margin: 0; font-size: 17px; font-weight: 700; font-variant-numeric: tabular-nums; }
  small { display: block; font-size: 13px; font-weight: 400; color: var(--text-2); }
  .hold .hint { font-size: 13px; color: var(--text-2); line-height: 1.5; }
  .err.err { color: var(--neg-ink); font-size: 13px; }
  .sheet-actions, .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
  .sheet-actions .btn-danger-text { margin-right: auto; }
  h3 { font-size: 16px; font-weight: 700; padding-top: 14px; border-top: 1px solid var(--rule); }
  ul { list-style: none; }
  li { display: flex; align-items: center; gap: 10px; min-height: 44px; font-size: 14px; border-bottom: 1px solid var(--rule); }
  li:last-child { border-bottom: 0; }
  li > span { flex: 1; }
  li > button:not(.pick *), li > i { width: 44px; height: 44px; font-size: 20px; color: var(--text-2); }
  .pick button { display: flex; justify-content: space-between; align-items: center; gap: 12px; width: 100%; min-height: 56px; padding: 8px 0; text-align: left; font-size: 15px; font-weight: 600; }
  .pick i { font-style: normal; color: var(--text-2); }
  .linkbtn { color: var(--accent-ink); font-weight: 600; padding: 4px; }
  button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
</style>
