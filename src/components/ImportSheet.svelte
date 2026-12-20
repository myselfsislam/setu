<script lang="ts">
  // LAZY chunk (ADR-006): reached only through lazy.ts -> LazySheetHost. INDmoney on-device import, architecture §7.3,
  // ux-strategy §7.4. idle -> reading -> enriching -> preview -> applying -> done | error. Nothing is saved before Confirm.
  // SEC-D6: the File / ArrayBuffer live only in this component; nothing about the file is persisted or logged.
  import { get } from 'svelte/store';
  import { onDestroy } from 'svelte';
  import { appState, currentHoldings, fxMeta } from '$lib/store';
  import { ImportFail, applyImport, planImport, readStatement, resolveLegacyMfIsins, templateCsv } from '$lib/import';
  import { ensureUsdInr } from '$lib/fx';
  import { fxSane } from '$lib/safety';
  import { netWorth } from '$lib/wealth/networth';
  import { londonToday } from '$lib/wealth/taxYear';
  import { AC_LABEL as CLASS, newHoldingId as newId } from '$lib/wealth/holdings';
  import { log, newRunId } from '$lib/log';
  import { gbp, inrCompact, longDate } from '$lib/format';
  import type { AssetClass, FxQuote, Holding, ImportErrorCode, ImportPlan, ParseResult, SheetPayload, SheetResult, SkipReason } from '$lib/types';

  // Runes mode (lazy budget, ADR-006): smaller compiled output than legacy `$:` components.
  let { payload, onClose }: { payload: SheetPayload; onClose: (r?: SheetResult) => void } = $props();

  type Phase = 'idle' | 'reading' | 'enriching' | 'preview' | 'applying' | 'error';
  let phase = $state<Phase>('idle');
  let err = $state<ImportErrorCode | 'quota' | null>(null);
  let parsed = $state.raw<ParseResult | null>(null);
  let plan = $state.raw<ImportPlan | null>(null);
  let resolved = new Map<string, string>();
  let usd = $state.raw<{ rate: number; at: string; source: 'live' | 'cache' | 'default' } | null>(null);
  let manualUsd = $state('');
  let progress = $state.raw({ done: 0, total: 0 });
  let include = $state.raw(new Set<string>());
  let replanned = $state(false);
  let ac: AbortController | null = null;
  let fileInput = $state<HTMLInputElement>();
  const today = londonToday(new Date());
  let run = newRunId();

  const holdingsNow = currentHoldings;

  const ERR: Record<ImportErrorCode | 'quota', string> = {
    'empty': 'This file is empty. Download the statement again and choose the new file.',
    'unsupported-type': 'Setu reads Excel (.xlsx) and CSV files. This file is a different type.',
    'too-large': 'This file is over 10 MB. Holdings statements are much smaller, so check you picked the right file.',
    'too-many-rows': 'This file has more than 20,000 rows, which is more than Setu imports at once.',
    'too-many-cells': "This file has far more columns or cells than a holdings statement, so Setu didn't open it.",
    'zip-bomb': "This file expands to far more data than a statement should, so Setu didn't open it.",
    'no-headers': "Setu couldn't find holding columns (such as name, ISIN or current value) in this file. Use the Setu CSV template instead.",
    'unreadable': 'This file couldn\'t be read. It may be damaged or password-protected. Open it, save it as .xlsx or CSV, and try again.',
    'xlsx-unsupported-browser': "This browser can't open Excel files. Save the statement as CSV, or use a recent version of Chrome, Edge, Firefox or Safari.",
    'quota': "Your browser's storage for Setu is full, so nothing was imported. Download a backup, then remove entries you no longer need.",
  };
  const SKIP: Record<SkipReason, string> = {
    'no-identifier': 'No name, ISIN or symbol', 'no-value': 'No current value', 'zero-units': 'Zero units (sold)',
    'bad-number': "Value isn't a number", 'total-row': 'Total row', 'unknown-class': "Type not recognised, so it's counted under Other",
    'usd-no-rate': "In US dollars, and there's no rate yet. Enter one below",
  };

  function quote(): FxQuote {
    const m = get(fxMeta), manual = Number(manualUsd);
    const u = fxSane('usdInr', manual) ? { rate: manual, at: today, source: 'default' as const } : usd;
    return { gbpInr: m.rate, gbpAt: m.at, gbpSource: m.source, usdInr: u?.rate ?? null, usdAt: u?.at ?? null, usdSource: u?.source ?? null };
  }
  const replan = () => { if (parsed) plan = planImport(holdingsNow(), parsed, quote(), today, resolved); };

  async function onFile(file: File | undefined) {
    if (!file) return;
    ac?.abort(); ac = new AbortController();
    const signal = ac.signal, t0 = performance.now();
    run = newRunId(); err = null; plan = null; parsed = null; usd = null; manualUsd = ''; include = new Set(); replanned = false;
    phase = 'reading';
    log('import.start', { run, bytes: file.size });
    try {
      parsed = await readStatement(file, signal);
      log('import.parsed', { run, rows: parsed.rows.length, skipped: parsed.skipped.length, ms: Math.round(performance.now() - t0) });
      phase = 'enriching';
      if (parsed.rows.some(r => r.ccy === 'USD')) usd = await ensureUsdInr(signal);
      const H = holdingsNow();
      if (H.some(h => h.cty === 'in' && h.src === 'mf' && !h.isin && h.code)) {
        // Best effort, skippable: "Skip duplicate check" aborts only the resolver, never the import.
        skipAc = new AbortController();
        try {
          resolved = await resolveLegacyMfIsins(H, { signal: AbortSignal.any([signal, skipAc.signal]), onProgress: (done, total) => (progress = { done, total }) });
        } catch (e) {
          if (signal.aborted) throw e;
          resolved = new Map();
        }
      }
      replan();
      phase = 'preview';
      log('import.planned', { run, add: plan!.add.length, update: plan!.update.length, remove: plan!.remove.length, overlap: plan!.overlap.length });
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') { phase = 'idle'; return; }
      err = e instanceof ImportFail ? e.code : 'unreadable';
      phase = 'error';
      log('import.failed', { run, code: err }, 'warn');
    }
  }
  // svelte-ignore state_referenced_locally
  if (payload.file) onFile(payload.file);

  let skipAc: AbortController | null = null;
  function skipResolver() { skipAc?.abort(); }

  const n = $derived(plan ? plan.add.length + plan.update.length + plan.remove.length + plan.overlap.filter(x => include.has(x.xid)).length : 0);
  const after = $derived(plan ? netWorth(applyImport(holdingsNow(), plan, { includeOverlap: include, today, newId: () => 'preview' }), quote().gbpInr) : null);
  const before = netWorth(holdingsNow(), get(fxMeta).rate);
  const usdSkipped = $derived(plan ? plan.skipped.some(s => s.reason === 'usd-no-rate') : false);

  function toggle(xid: string) { const s = new Set(include); if (!s.delete(xid)) s.add(xid); include = s; }

  function confirm() {
    if (!plan || !parsed) return;
    phase = 'applying';
    // Another tab may have written since the preview: reload, re-plan, and show the preview again if anything moved.
    const shape = (p: ImportPlan) => [p.add.length, p.update.length, p.unchanged.length, p.remove.length, p.overlap.length].join();
    const was = shape(plan);
    appState.reload();
    replan();
    if (shape(plan!) !== was) { replanned = true; phase = 'preview'; return; }
    const p = plan!, inc = include;
    const r = appState.commitUndoable(s => ({ ...s, holdings: applyImport(s.holdings ?? [], p, { includeOverlap: inc, today, newId }) }));
    if (!r.ok) { err = 'quota'; phase = 'error'; log('import.failed', { run, code: 'quota' }, 'warn'); return; }
    const count = n; // read before clearing: n is derived from plan
    log('import.applied', { run, n: count });
    parsed = null; plan = null; // SEC-D6: drop file-derived data
    onClose(count === 0 ? {} : { message: `Imported ${count} holdings from INDmoney.`, token: r.token });
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([templateCsv()], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'setu-holdings-template.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function onDrop(e: DragEvent) {
    e.preventDefault();
    const files = e.dataTransfer?.files;
    if (files && files.length > 1) { err = null; return; }
    onFile(files?.[0]);
  }
  onDestroy(() => { ac?.abort(); parsed = null; plan = null; });
  const counts = (p: ImportPlan) => [
    { k: 'new', n: p.add.length, t: 'new' }, { k: 'updated', n: p.update.length, t: 'updated' },
    { k: 'unchanged', n: p.unchanged.length, t: 'unchanged' }, { k: 'removed', n: p.remove.length, t: 'no longer held' },
    { k: 'overlap', n: p.overlap.length, t: 'already in Setu' }, { k: 'skipped', n: p.skipped.length, t: 'skipped' },
  ];
</script>

<div class="imp">
  {#if phase === 'idle' || phase === 'error'}
    <ol class="how">
      <li>Download your holdings statement from INDmoney (Excel or CSV).</li>
      <li>Choose it or drop it here.</li>
      <li>Check the preview, then import.</li>
    </ol>
    <div class="drop" role="presentation" ondragover={e => e.preventDefault()} ondrop={onDrop}>
      <p>Drop your statement here or</p>
      <button type="button" class="btn btn-primary btn-sm" data-testid="imp-choose" onclick={() => fileInput?.click()}>Choose file</button>
      <input bind:this={fileInput} class="vh" type="file" accept=".xlsx,.csv,text/csv" data-testid="imp-file" tabindex="-1"
             onchange={e => { onFile(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} />
      <small>Excel (.xlsx) or CSV, up to 10 MB</small>
    </div>
    {#if phase === 'error' && err}<p class="err" role="alert" data-testid="imp-error" data-code={err}>{ERR[err]}</p>{/if}
    <p class="trust">The file is read on this device and never uploaded. The holdings you import are saved with the rest of your Setu data.</p>
    <details class="tpl">
      <summary>No statement? Use the Setu CSV template</summary>
      <p>Columns: asset_class, name, isin, symbol, units, invested, current_value, currency, as_of. asset_class is in_stock, in_mf, us_stock or in_other; currency is INR or USD; dates are YYYY-MM-DD.</p>
      <button type="button" class="btn btn-secondary btn-sm" data-testid="imp-template" onclick={downloadTemplate}>Download template</button>
    </details>
  {:else if phase === 'reading' || phase === 'enriching'}
    <ol class="steps" aria-live="polite">
      <li class:done={phase === 'enriching'}>{phase === 'enriching' ? '✓ ' : ''}Reading file</li>
      {#if phase === 'enriching'}
        <li>Checking the US dollar rate and funds already in Setu{progress.total ? ` (checked ${progress.done} of ${progress.total} funds)` : ''}</li>
      {/if}
    </ol>
    <div class="acts">
      {#if phase === 'enriching' && progress.total}<button type="button" class="btn btn-secondary btn-sm" onclick={skipResolver}>Skip duplicate check</button>{/if}
      <button type="button" class="btn btn-secondary btn-sm" onclick={() => { ac?.abort(); onClose(); }}>Cancel</button>
    </div>
  {:else if plan}
    {#if replanned}<p class="banner" role="status">Your data changed in another tab, so the preview has been updated. Check it again.</p>{/if}
    <p class="sum" data-testid="imp-summary">
      {parsed?.asOf ? `Statement as of ${longDate(plan.asOf)}` : "No statement date found, so today's date will be used"} ·
      {plan.add.length + plan.update.length + plan.unchanged.length} holdings · {inrCompact(plan.totalInr)}
    </p>
    <ul class="chips">
      {#each counts(plan) as c (c.k)}<li class:zero={c.n === 0} data-testid={'imp-count-' + c.k}>{c.n} {c.t}</li>{/each}
    </ul>
    <table class="cls">
      <caption class="vh">By asset class</caption>
      <thead><tr><th scope="col">Class</th><th scope="col">Value</th></tr></thead>
      <tbody>
        {#each Object.entries(plan.totals) as [k, v] (k)}{#if v > 0}<tr><th scope="row">{CLASS[k as AssetClass]}</th><td>{inrCompact(v)}</td></tr>{/if}{/each}
      </tbody>
    </table>
    {#if after}
      <p class="after">Net worth after import: <strong data-testid="imp-nw-after">{gbp(after.gbp)}</strong> · {inrCompact(after.inr)}
        ({after.gbp - before.gbp >= 0 ? '+' : '−'}{gbp(Math.abs(after.gbp - before.gbp))})</p>
    {/if}
    {#if plan.remove.length}
      <h3>Will be removed</h3>
      <ul class="list">{#each plan.remove as h (h.id)}<li>{h.name}</li>{/each}</ul>
      <p class="note">Not in this statement. Removing only affects holdings imported from INDmoney.</p>
    {/if}
    {#if plan.overlap.length}
      <h3>Already in Setu</h3>
      <ul class="list">
        {#each plan.overlap as o (o.xid)}
          <li><label class="chk"><input type="checkbox" checked={include.has(o.xid)} onchange={() => toggle(o.xid)} data-testid="imp-overlap" />
            <span>{o.row.name} · matches '{o.overlapWith?.name}' tracked in Setu ({o.overlapBy === 'symbol' ? 'same symbol' : 'same ISIN'}). Import anyway</span></label></li>
        {/each}
      </ul>
    {/if}
    {#if plan.skipped.length}
      <details open={plan.skipped.length <= 5}>
        <summary>Skipped ({plan.skipped.length})</summary>
        <ul class="list">{#each plan.skipped as s}<li>Line {s.line}: {s.label} · {SKIP[s.reason]}</li>{/each}</ul>
      </details>
    {/if}
    {#if plan.usd}
      <p class="note">US stocks converted at $1 = ₹{plan.usd.rate.toFixed(2)} ({longDate(plan.usd.at)}).</p>
    {:else if usdSkipped}
      <label class="fld"><span>$1 = ₹</span><input type="text" inputmode="decimal" value={manualUsd} data-testid="imp-usd" aria-describedby="usd-help"
               oninput={e => { manualUsd = e.currentTarget.value; replan(); }} />
        <small id="usd-help">Enter today's rate (between 40 and 200) to include US stocks.</small></label>
    {/if}
    <footer class="foot">
      <button type="button" class="btn btn-secondary btn-sm" onclick={() => onClose()}>Cancel</button>
      {#if n === 0}
        <button type="button" class="btn btn-primary btn-sm" data-testid="imp-confirm" disabled={phase === 'applying'} onclick={confirm}>Done</button>
      {:else}
        <button type="button" class="btn btn-primary btn-sm" data-testid="imp-confirm" aria-busy={phase === 'applying'} disabled={phase === 'applying'} onclick={confirm}>
          {phase === 'applying' ? 'Importing…' : `Import ${n} holdings`}</button>
      {/if}
    </footer>
  {/if}
</div>

<style>
  .imp { display: grid; gap: 12px; font-size: 14px; }
  .how { padding-left: 20px; color: var(--ink); display: grid; gap: 4px; }
  .drop { border: 2px dashed var(--field-border); border-radius: var(--r-lg); padding: 20px; display: grid; gap: 8px; justify-items: center; text-align: center; }
  .drop small, .trust, .note, small { font-size: 12.5px; color: var(--text-2); }
  .err { color: var(--neg-ink); font-size: 13px; }
  .tpl summary, details summary { cursor: pointer; font-weight: 600; color: var(--accent-ink); }
  .tpl p { margin: 8px 0; font-size: 12.5px; color: var(--text-2); }
  .steps { list-style: none; display: grid; gap: 6px; }
  .steps .done { color: var(--pos-ink); }
  .acts, .foot { display: flex; justify-content: flex-end; gap: 8px; }
  .foot { position: sticky; bottom: 0; background: var(--card); padding-top: 8px; }
  .banner { background: var(--t-marigold); color: var(--warn-ink); padding: 8px 12px; border-radius: var(--r-sm); font-size: 13px; }
  .sum { font-weight: 600; }
  .chips { list-style: none; display: flex; flex-wrap: wrap; gap: 6px; }
  .chips li { padding: 4px 10px; border-radius: 50px; background: var(--t-indigo); color: var(--accent-ink); font-size: 12.5px; font-weight: 600; }
  .chips li.zero { background: none; border: 1px solid var(--rule); color: var(--text-2); font-weight: 500; }
  .cls { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  .cls th, .cls td { padding: 6px 4px; border-bottom: 1px solid var(--rule); text-align: right; font-size: 13px; }
  .cls th:first-child { text-align: left; }
  .after { font-size: 14px; }
  h3 { font-size: 13px; font-weight: 700; }
  .list { list-style: none; display: grid; gap: 4px; font-size: 13px; }
  .chk { display: flex; gap: 8px; align-items: flex-start; }
  .fld { display: grid; gap: 6px; }
  .fld input { min-height: 44px; padding: 10px 12px; border: 1.5px solid var(--field-border); border-radius: var(--r-sm); background: var(--card); color: var(--ink); font: inherit; }
</style>
