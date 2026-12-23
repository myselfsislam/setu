<script lang="ts">
  // LAZY chunk (ADR-006): reached only through lazy.ts -> LazySheetHost. ISA editor, ux-strategy §7.5, ADR-005.
  // Draft model (architecture §7.1, Q11): every action applies ONE pure writer to the draft; the UI renders draft.value,
  // isaReturn(draft) and isaAllowance(with draft) and does no arithmetic of its own. Save = one strict store write.
  import { appState, currentHoldings } from '$lib/store';
  import { addContribution, createIsa, removeContribution, setContributionKind, setIsaFields } from '$lib/wealth/isaWrite';
  import { isaAllowance, isaReturn, isIsa, isLinked, validateContribution, validateIsaFields } from '$lib/wealth/isa';
  import { londonToday, taxYearOf } from '$lib/wealth/taxYear';
  import { deleteHolding, newHoldingId as newId } from '$lib/wealth/holdings';
  import { gbp, longDate, signOf } from '$lib/format';
  import type { ContribKind, DatedAmount, Holding, IsaFieldsPatch, IsaType, SheetPayload, SheetResult } from '$lib/types';

  // Runes mode (lazy budget, ADR-006): smaller compiled output than legacy `$:` components.
  let { payload, onClose }: { payload: SheetPayload; onClose: (r?: SheetResult) => void } = $props();

  const today = londonToday(new Date());
  const year = taxYearOf(today);
  const maxDate = `${+today.slice(0, 4) + 1}${today.slice(4)}`;
  const sign = signOf;
  /** '' -> null (blank); otherwise a number (NaN when not numeric, which validation rejects). */
  const num = (s: string | number | null | undefined): number | null => (String(s ?? '').trim() === '' ? null : Number(s));
  const holdingsNow = currentHoldings;
  const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

  // ── Mode ──
  // svelte-ignore state_referenced_locally
  const stored = payload.id ? holdingsNow().find(h => h.id === payload.id && isIsa(h) && !isLinked(h)) : undefined;
  const editing = !!stored;
  let base = $state.raw<Holding | undefined>(stored ? clone(stored) : undefined);
  let draft = $state.raw<Holding | undefined>(stored ? clone(stored) : undefined);

  // ── Fields (strings, as typed) ──
  let type = $state<IsaType>((stored?.type as IsaType) ?? 'cashisa');
  let provider = $state(stored?.provider ?? '');
  let valueStr = $state(stored ? String(+stored.value || 0) : '');
  let paidStr = $state(stored && +stored.paid > 0 ? String(+stored.paid) : '');
  let aerStr = $state(stored && typeof stored.aer === 'number' ? String(stored.aer) : '');

  // Create: payments listed (already inside the balance). Edit: one new-payment form + removed strips.
  let rows = $state<{ d: string; amt: string; transfer: boolean }[]>([]);
  let nd = $state(today), namt = $state(''), ntransfer = $state(false), alsoAdd = $state(true);
  let removed = $state.raw<{ kind: ContribKind; t: DatedAmount }[]>([]);
  let tried = $state(false), storeErr = $state(''), conflict = $state(''), payErr = $state<'amount' | 'date' | null>(null);

  // ── Validation (ISA-9, SEC-D5) ──
  const patch = $derived({ value: num(valueStr) ?? NaN, totalPaidIn: num(paidStr), aer: type === 'cashisa' ? num(aerStr) : null,
               provider } satisfies IsaFieldsPatch);
  const fieldErr = $derived(validateIsaFields(patch));
  const rowErr = $derived(rows.map(r => validateContribution(r.d, num(r.amt) ?? NaN, today)));
  const valid = $derived(!fieldErr && rowErr.every(e => e === null));

  // ── Live draft: what Save would store ──
  function preview(): Holding | null {
    if (!valid) return null;
    try {
      if (!editing) {
        return createIsa({ provider, type, value: patch.value, totalPaidIn: patch.totalPaidIn, aer: patch.aer,
          contrib: rows.filter(r => !r.transfer).map(r => [r.d, Number(r.amt)] as DatedAmount),
          isaXfer: rows.filter(r => r.transfer).map(r => [r.d, Number(r.amt)] as DatedAmount) }, today, 'draft');
      }
      return draft ? setIsaFields(draft, patch, today) : null;
    } catch { return null; }
  }
  const live = $derived(preview());
  const ret = $derived(live ? isaReturn(live) : null);
  const after = $derived(isaAllowance(live ? [...holdingsNow().filter(h => h.id !== (base?.id ?? '')), live] : holdingsNow(), today, $appState.profile?.moved));
  const listed = $derived(live ? [...(live.contrib ?? []), ...(live.isaXfer ?? [])].reduce((t, c) => t + (+c[1] || 0), 0) : 0);

  // ── Edit actions: one pure writer per action, on the draft ──
  function addPayment() {
    payErr = validateContribution(nd, num(namt) ?? NaN, today);
    if (payErr || !draft) return;
    draft = addContribution(draft, nd, Number(namt), ntransfer, today, { moveValue: alsoAdd && !ntransfer });
    valueStr = String(draft.value);
    // Keep an unknown basis unknown: a blank Total paid in stays blank, so no return is invented (ADR-005 rule 3).
    if (paidStr.trim() !== '') paidStr = String(draft.paid);
    namt = ''; ntransfer = false;
  }
  function removePayment(kind: ContribKind, i: number) {
    if (!draft) return;
    const t = (draft[kind] ?? [])[i];
    draft = removeContribution(draft, kind, i, today, { moveValue: false }); // ADR-005 rule 4: balance came from provider
    removed = [...removed, { kind, t }];
  }
  function undoRemove(k: number) {
    const r = removed[k];
    if (!draft) return;
    draft = addContribution(draft, r.t[0], r.t[1], r.kind === 'isaXfer', today, { moveValue: false });
    removed = removed.filter((_, j) => j !== k);
  }
  function toggleKind(kind: ContribKind, i: number) {
    if (draft) draft = setContributionKind(draft, kind, i, kind === 'contrib' ? 'isaXfer' : 'contrib');
  }

  // ── Save / delete ──
  function save() {
    tried = true; storeErr = ''; conflict = '';
    const h = preview();
    if (!valid || !h) return;
    if (!editing) {
      const fresh = { ...h, id: newId() };
      const r = appState.tryUpdate(s => ({ ...s, holdings: [...(s.holdings ?? []), fresh] }));
      if (r.ok) onClose(); else storeErr = "Couldn't save: your browser's storage for Setu is full.";
      return;
    }
    // Re-read before writing: never overwrite an ISA another tab (or legacy) changed since the editor opened.
    const cur = holdingsNow().find(x => x.id === base!.id);
    if (!cur || JSON.stringify(cur) !== JSON.stringify(stored)) {
      conflict = 'This ISA changed in another tab. The editor now shows the saved version.';
      if (cur) { base = clone(cur); draft = clone(cur); valueStr = String(+cur.value || 0); paidStr = +cur.paid > 0 ? String(+cur.paid) : ''; }
      return;
    }
    const r = appState.tryUpdate(s => ({ ...s, holdings: (s.holdings ?? []).map(x => (x.id === h.id ? h : x)) }));
    if (r.ok) onClose(); else storeErr = "Couldn't save: your browser's storage for Setu is full.";
  }
  function del() {
    if (!base) return;
    const id = base.id, label = `${base.provider ?? ''} ${base.type === 'cashisa' ? 'Cash ISA' : 'Stocks & Shares ISA'}`.trim();
    const r = appState.commitUndoable(s => ({ ...s, holdings: deleteHolding(s.holdings ?? [], id).holdings }));
    if (r.ok) onClose({ message: `Deleted ${label}.`, token: r.token });
    else storeErr = "Couldn't save: your browser's storage for Setu is full.";
  }

  const ERR = {
    value: 'Enter your balance in pounds, for example 8000.',
    paid: 'Enter £0 or more, or leave it blank.',
    aer: 'Enter an AER between 0 and 100, or leave it blank.',
    amount: 'Enter an amount above £0.',
    date: `Enter a date between 1 Jan 2000 and ${longDate(maxDate)}.`,
  } as const;
  const thisYear = (d: string) => d >= year.start && d <= year.end;
  const autofocus = (node: HTMLElement, on: boolean) => { if (on) queueMicrotask(() => node.focus()); };
</script>

<form class="isa" novalidate onsubmit={e => { e.preventDefault(); save(); }}>
  {#if !editing}
    <div class="seg" role="radiogroup" aria-label="ISA type">
      <button type="button" role="radio" aria-checked={type === 'cashisa'} onclick={() => (type = 'cashisa')}>Cash ISA</button>
      <button type="button" role="radio" aria-checked={type === 'isa'} onclick={() => (type = 'isa')}>Stocks &amp; Shares ISA</button>
    </div>
  {/if}

  <label class="fld"><span class="lbl">Provider</span>
    <input type="text" maxlength="80" placeholder="e.g. Plum" bind:value={provider} data-testid="isa-provider" use:autofocus={!payload.focus} /></label>

  <label class="fld"><span class="lbl">Balance today (£)</span>
    <input type="text" inputmode="decimal" bind:value={valueStr} data-testid="isa-value"
           aria-invalid={tried && fieldErr === 'value'} aria-describedby="isa-value-help" />
    <small id="isa-value-help" class:err={tried && fieldErr === 'value'}>{tried && fieldErr === 'value' ? ERR.value : "As shown in your provider's app."}</small></label>

  {#if type === 'cashisa'}
    <label class="fld"><span class="lbl">AER % <span class="opt">(optional)</span></span>
      <input type="text" inputmode="decimal" bind:value={aerStr} data-testid="isa-aer" aria-invalid={tried && fieldErr === 'aer'} aria-describedby="isa-aer-help" />
      {#if tried && fieldErr === 'aer'}<small id="isa-aer-help" class="err">{ERR.aer}</small>{/if}</label>
  {/if}

  <label class="fld"><span class="lbl">Total paid in (£) <span class="opt">(optional)</span></span>
    <input type="text" inputmode="decimal" bind:value={paidStr} data-testid="isa-paid" use:autofocus={payload.focus === 'paid'}
           aria-invalid={tried && fieldErr === 'paid'} aria-describedby="isa-paid-help isa-paid-live" />
    <small id="isa-paid-help" class:err={tried && fieldErr === 'paid'}>{tried && fieldErr === 'paid' ? ERR.paid : "Everything you've put in since you opened it, including earlier years and transfers in. Leave blank if you don't know."}</small></label>
  <p class="live" id="isa-paid-live" aria-live="polite" data-testid="isa-paid-live">
    {#if ret}{type === 'cashisa' ? `Interest earned: ${sign(ret.gain)}${gbp(Math.abs(ret.gain))}` : `Return: ${sign(ret.gain)}${gbp(Math.abs(ret.gain))} (${sign(ret.gain)}${Math.abs(ret.pct).toFixed(1)}%)`}
    {:else}Add total paid in to see your return{/if}
  </p>
  {#if listed > 0 && listed !== num(paidStr)}
    <button type="button" class="linkbtn" data-testid="isa-use-paid" onclick={() => (paidStr = String(listed))}>Use {gbp(listed)} (payments listed)</button>
  {/if}

  <fieldset class="pay">
    <legend>Payments this tax year ({longDate(year.start)} – {longDate(year.end)})</legend>
    {#if !editing}
      {#each rows as r, i}
        <div class="prow">
          <input type="date" aria-label={`Payment ${i + 1} date`} bind:value={r.d} aria-invalid={tried && rowErr[i] === 'date'} />
          <input type="text" inputmode="decimal" aria-label={`Payment ${i + 1} amount`} bind:value={r.amt} aria-invalid={tried && rowErr[i] === 'amount'} />
          <label class="chk"><input type="checkbox" bind:checked={r.transfer} /> Transfer from another ISA</label>
          <button type="button" class="rm" aria-label={`Remove payment ${i + 1}`} onclick={() => (rows = rows.filter((_, j) => j !== i))}>×</button>
          {#if tried && rowErr[i]}<small class="err">{ERR[rowErr[i] ?? 'amount']}</small>{/if}
        </div>
      {/each}
      <button type="button" class="btn btn-secondary btn-sm" data-testid="isa-add-row" onclick={() => (rows = [...rows, { d: today, amt: '', transfer: false }])}>+ Add a payment</button>
      <p class="note">Payments you list here are already part of the balance above.</p>
    {:else if draft}
      {#each [{ k: 'contrib', L: draft.contrib ?? [] }, { k: 'isaXfer', L: draft.isaXfer ?? [] }] as grp}
        {#each grp.L as t, i}
          <div class="prow ro" class:earlier={!thisYear(t[0])}>
            <span>{longDate(t[0])}</span><span class="amt">{gbp(+t[1] || 0)}</span>
            <label class="chk"><input type="checkbox" checked={grp.k === 'isaXfer'} onchange={() => toggleKind(grp.k === 'contrib' ? 'contrib' : 'isaXfer', i)} /> Transfer from another ISA</label>
            <button type="button" class="rm" aria-label={`Remove payment of ${gbp(+t[1] || 0)} on ${longDate(t[0])}`} onclick={() => removePayment(grp.k === 'contrib' ? 'contrib' : 'isaXfer', i)}>×</button>
          </div>
        {/each}
      {/each}
      {#each removed as r, k}
        <p class="strip" role="status">Payment of {gbp(r.t[1])} on {longDate(r.t[0])} removed · <button type="button" class="linkbtn" onclick={() => undoRemove(k)}>Undo</button></p>
      {/each}
      <div class="prow new">
        <input type="date" aria-label="New payment date" bind:value={nd} />
        <input type="text" inputmode="decimal" aria-label="New payment amount" placeholder="Amount" bind:value={namt} data-testid="isa-new-amt" />
        <label class="chk"><input type="checkbox" bind:checked={ntransfer} /> Transfer from another ISA</label>
        {#if !ntransfer}
          <label class="chk"><input type="checkbox" bind:checked={alsoAdd} data-testid="isa-also-add" />
            Also add to balance{#if num(namt) && draft} ({gbp(+draft.value || 0)} → {gbp((+draft.value || 0) + (Number(namt) || 0))}){/if}</label>
        {/if}
        <button type="button" class="btn btn-secondary btn-sm" data-testid="isa-add-pay" onclick={addPayment}>Add payment</button>
        {#if payErr}<small class="err" role="alert">{ERR[payErr]}</small>{/if}
      </div>
      <p class="note">Correcting or removing a payment doesn't change the balance. Update Balance today if your provider's figure changed.</p>
    {/if}
  </fieldset>

  <p class="effect" class:over={after.over > 0}>
    {after.over > 0 ? `This puts you ${gbp(after.over)} over your ${after.year.label.replace('-', '–')} allowance.` : `This leaves ${gbp(after.left)} of your ${after.year.label.replace('-', '–')} allowance.`}
  </p>
  {#if conflict}<p class="err" role="alert">{conflict}</p>{/if}
  {#if storeErr}<p class="err" role="alert">{storeErr}</p>{/if}

  <footer class="foot">
    {#if editing}<button type="button" class="btn btn-danger-text btn-sm" data-testid="isa-delete" onclick={del}>Delete this ISA</button>{/if}
    <span class="sp"></span>
    <button type="button" class="btn btn-secondary btn-sm" onclick={() => onClose()}>Cancel</button>
    <button type="submit" class="btn btn-primary btn-sm" data-testid="isa-save">Save</button>
  </footer>
  <p class="trust">Saved on this device only.</p>
</form>

<style>
  .isa { display: grid; gap: 12px; }
  .seg { display: flex; gap: 6px; }
  .seg button { flex: 1; padding: 9px; border: 1.5px solid var(--field-border); background: var(--card); border-radius: var(--r-sm); font-weight: 500; font-size: 14px; }
  .seg button[aria-checked='true'] { background: var(--indigo); border-color: var(--indigo); color: #fff; font-weight: 600; }
  .seg button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  .fld { display: grid; gap: 6px; }
  .lbl { font-size: 13px; font-weight: 500; color: var(--text-2); }
  .opt { font-weight: 400; }
  input[type='text'], input[type='date'] {
    width: 100%; min-height: 44px; padding: 10px 12px; border: 1.5px solid var(--field-border); border-radius: var(--r-sm);
    background: var(--card); color: var(--ink); font: inherit; font-size: 15px; font-variant-numeric: tabular-nums;
  }
  input:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
  input[aria-invalid='true'] { border-color: var(--neg-ink); }
  small { font-size: 12.5px; color: var(--text-2); }
  .err { color: var(--neg-ink); font-size: 12.5px; }
  .live { font-size: 13px; font-weight: 600; color: var(--ink); margin-top: -4px; }
  .linkbtn { color: var(--accent-ink); font-weight: 600; font-size: 13px; text-align: left; padding: 0; justify-self: start; }
  .pay { border: 0; padding: 0; margin: 0; display: grid; gap: 8px; }
  legend { font-size: 13px; font-weight: 600; margin-bottom: 8px; }
  .prow { display: grid; grid-template-columns: 1fr 1fr 36px; gap: 8px; align-items: center; }
  .prow .chk { grid-column: 1 / -1; }
  .prow.ro { grid-template-columns: 1fr auto 36px; font-size: 14px; padding: 6px 0; border-bottom: 1px solid var(--rule); }
  .prow.ro .chk { grid-column: 1 / 3; }
  .prow.earlier { color: var(--text-2); }
  .prow.new { grid-template-columns: 1fr 1fr; }
  .prow.new .btn { grid-column: 1 / -1; justify-self: start; }
  .amt { text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; }
  .chk { display: flex; gap: 8px; align-items: center; font-size: 13px; color: var(--text-2); }
  .rm { width: 36px; height: 36px; border-radius: 50%; font-size: 20px; color: var(--text-2); }
  .rm:focus-visible { outline: 2px solid var(--focus); }
  .strip { font-size: 13px; color: var(--text-2); }
  .note { font-size: 12.5px; color: var(--text-2); }
  .effect { font-size: 13px; font-weight: 600; }
  .effect.over { color: var(--neg-ink); }
  .foot { display: flex; align-items: center; gap: 8px; position: sticky; bottom: 0; background: var(--card); padding-top: 8px; }
  .sp { flex: 1; }
  .trust { font-size: 12px; color: var(--text-2); text-align: right; }
</style>
