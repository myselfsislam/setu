<script lang="ts">
  // LAZY chunk. Say or type what you spent, or pick a picture of a bill. Setu fills in the rows; nothing is saved until you press Add.
  import { onDestroy, onMount } from 'svelte';
  import { appState, fxRate } from '$lib/store';
  import { today } from '$lib/clock';
  import { allCats } from '$lib/categories';
  import { gbp2, shortDate } from '$lib/format';
  import { addDays } from '$lib/daily';
  import { uid } from '$lib/moneyEdit';
  import { alreadyThere, joinHeard, parseBill, parseSpeech, type Draft } from '$lib/quickAdd';
  import { addEntries, payable, usualIsa } from '$lib/wealth/isaLink';
  import IsaPick from './IsaPick.svelte';
  import { NotAPicture, readPicture } from '$lib/ocr';
  import type { SheetPayload, SheetResult, SpendItem } from '$lib/types';

  let { payload, onClose }: { payload: SheetPayload; onClose: (r?: SheetResult) => void } = $props();
  // svelte-ignore state_referenced_locally
  const file = payload.file, C = allCats($appState);
  type Row = { id: string; amt: string; note: string; cat: string; date: string; hint: string; isa: string };
  let rows = $state<Row[]>([]), kept = $state<string[]>([]), err = $state(''), status = $state(''), text = $state('');

  function toRow(d: Draft): Row {
    let amt = d.amt, hint = '';
    if (d.cur === 'inr' && amt) { hint = `₹${amt.toLocaleString('en-IN')} at ₹${$fxRate.toFixed(2)} to £1.${d.sure ? '' : ' Check the amount: the ₹ sign is easily misread.'}`; amt = amt / $fxRate; }
    else if (d.cur === 'other' && amt) { hint = `This isn’t in pounds (${amt}). Enter what you paid in £.`; amt = null; }
    else if (!amt) hint = file ? 'Setu couldn’t find the total. Enter it here.' : 'How much was it?';
    else if (!d.sure) hint = 'Setu isn’t sure this is the total. Check it against the bill.';
    return { id: uid(), amt: amt ? amt.toFixed(2) : '', note: d.note, cat: d.cat, date: d.date, hint, isa: usualIsa($appState) };
  }
  const twin = (r: Row) => alreadyThere($appState.items, parseFloat(r.amt), r.date);
  const drop = (id: string) => (rows = rows.filter(r => r.id !== id));

  // ── Voice ── the browser turns speech into text. Where it can do that on the device, Setu asks it to.
  type Rec = EventTarget & { lang: string; interimResults: boolean; continuous: boolean; processLocally?: boolean; start(): void; stop(): void; abort(): void;
    onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null };
  type RecClass = { new (): Rec; available?: (o: { langs: string[]; processLocally: boolean }) => Promise<string> };
  const W = window as unknown as { SpeechRecognition?: RecClass; webkitSpeechRecognition?: RecClass; Capacitor?: unknown };
  const Speech = W.Capacitor ? undefined : W.SpeechRecognition ?? W.webkitSpeechRecognition;   // the phone apps have no microphone permission
  const OK_KEY = 'setu-voice-ok', lang = /^en-(?!US)/i.test(navigator.language) ? navigator.language : 'en-GB';   // amounts are in pounds, which US English hears as a weight
  const QUIET = 4000;   // this long without a new word means you've finished
  let rec: Rec | null = null, listening = $state(false), gone = false, finish: (() => void) | null = null;
  /** `auto`: opened without pressing the button. Some browsers refuse that, which isn't an error: the button is there. */
  async function listen(auto = false) {
    if (!Speech || listening) return;
    err = ''; listening = true; status = 'Starting…';
    try { localStorage.setItem(OK_KEY, '1'); } catch { /* asked again next time */ }
    // "Say more" adds to the rows already here, with any changes made to them
    kept = rows.map(r => r.id); text = ''; let before = '', heard = '', failed = '', fresh = false, stopping = false, quiet = 0, stuck = 0;
    const r = new Speech(); rec = r;
    r.lang = lang; r.interimResults = true;
    r.continuous = !/android/i.test(navigator.userAgent);   // Android repeats itself in this mode; there, listening starts again after each phrase
    const done = () => {
      clearTimeout(quiet); clearTimeout(stuck);
      if (rec !== r) return;
      rec = null; finish = null; listening = false; status = '';
      if (heard) understand();
      else if (failed === 'not-allowed' && auto) { try { localStorage.removeItem(OK_KEY); } catch { /* nothing kept */ } }
      else if (failed === 'not-allowed') err = 'Setu can’t use the microphone. Allow it in your browser’s settings for this site, or type below.';
      else if (failed === 'service-not-allowed' || failed === 'language-not-supported') err = 'Voice isn’t available in this browser. Type below, or use the microphone on your keyboard.';
      else if (failed === 'network') err = 'Your browser needs a connection to understand speech. Type below instead.';
      else if (failed === 'audio-capture') err = 'No microphone was found. Type below instead.';
      else if (failed !== 'aborted' || stopping) err = 'Nothing was heard. Try again, or type below.';
    };
    finish = () => {
      if (stopping) return;
      stopping = true; status = 'Finishing…';
      stuck = window.setTimeout(() => { done(); try { r.abort(); } catch { /* already over */ } }, 2000);   // some browsers never say they've stopped
      try { r.stop(); } catch { done(); }
    };
    const begin = () => {
      fresh = false;
      try { r.start(); status = 'Listening… say what you spent'; } catch { if (!heard) failed = 'start'; done(); if (!heard) err = 'Couldn’t start listening. Try again, or type below.'; }
    };
    r.onresult = e => {
      if (rec !== r) return;
      const now = joinHeard(Array.from(e.results, x => x[0].transcript));
      if (!now) return;
      fresh = true; text = heard = `${before} ${now}`.trim();
      clearTimeout(quiet); if (!stopping) quiet = window.setTimeout(() => finish?.(), QUIET);
    };
    r.onerror = e => { failed = e.error; };
    r.onend = () => {
      if (rec !== r) return;
      if (failed === 'language-not-supported' && r.processLocally && !stopping) { failed = ''; r.processLocally = false; begin(); return; }
      if (fresh && !failed && !stopping) { before = heard; begin(); return; }   // the browser stopped at a pause; you may not have finished
      done();
    };
    try {
      const can = await Promise.race([Speech.available?.({ langs: [lang], processLocally: true }), new Promise<string>(ok => setTimeout(ok, 1000, ''))]);
      if (can === 'available') r.processLocally = true;
    } catch { /* older browser */ }
    if (!gone && rec === r && !stopping) begin();
  }
  function understand() { err = ''; rows = [...rows.filter(r => kept.includes(r.id)), ...parseSpeech(text, $today, C, $appState.items).map(toRow)]; }

  // ── Picture ──
  const ctl = new AbortController();
  let picUrl = $state(''), reading = $state(false);
  async function read() {
    if (!file) return;
    err = ''; reading = true; status = 'Opening the picture…';
    const slow = setTimeout(() => { if (reading) status += ' This can take a minute.'; }, 10000);
    try {
      const t = await readPicture(file, ctl.signal, s => { status = s === 'loading' ? 'Getting the reader ready. The first time downloads about 7 MB.' : 'Reading the bill…'; });
      if (!gone) rows = [toRow(parseBill(t, $today, C, $appState.items))];
    } catch (e) {
      if (gone) return;
      err = e instanceof NotAPicture ? 'Setu can’t open this file. Choose a screenshot or a photo (a PDF won’t work).' : 'The bill reader couldn’t load. Check your connection and try again, or fill it in below.';
      canRetry = !(e instanceof NotAPicture);
      rows = [toRow({ amt: null, cur: 'gbp', note: '', cat: C.some(c => c.k === 'other') ? 'other' : C[0]?.k ?? 'other', date: $today, sure: false })];
    } finally { clearTimeout(slow); reading = false; status = ''; }
  }
  let canRetry = $state(false);

  onMount(() => {
    if (file) { picUrl = URL.createObjectURL(file); read(); }
    else { let ok = false; try { ok = localStorage.getItem(OK_KEY) === '1'; } catch { /* ask */ } if (ok) listen(true); }
  });
  onDestroy(() => { gone = true; ctl.abort(); const r = rec; rec = null; try { r?.abort(); } catch { /* already over */ } if (picUrl) URL.revokeObjectURL(picUrl); });

  const good = (r: Row) => parseFloat(r.amt) >= 0.005 && parseFloat(r.amt) < 1e7;
  const minDay = $derived(addDays($today, -366));
  let missing = $state(false);
  function save() {
    const bad = rows.find(r => !good(r));
    if (bad) { err = 'Enter an amount above £0.'; document.getElementById('q-' + bad.id)?.focus(); return; }
    const picks = payable($appState).length > 0;
    if (picks && rows.some(r => r.cat === 'invest' && !r.isa)) { missing = true; return; }
    const now = Date.now();
    const items: SpendItem[] = rows.map((r, i) => ({
      id: r.id, date: /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.date <= $today ? r.date : $today, cat: r.cat,
      amt: Math.round(parseFloat(r.amt) * 100) / 100, note: r.note.trim() || undefined, created: now + i,
      isa: picks && r.cat === 'invest' && r.isa !== 'none' ? r.isa || undefined : undefined,
    }));
    if (!appState.tryUpdate(s => addEntries(s, items, $today)).ok) { err = 'Couldn’t save: storage on this device is full or blocked. Nothing has changed.'; return; }
    const one = items[0];
    onClose({ message: items.length > 1 ? `Added ${items.length} to Spending` : `Added ${gbp2(one.amt)}${one.note ? ' · ' + one.note : ''}${one.date === $today ? '' : ', ' + shortDate(one.date)}` });
  }
</script>

<div class="quick-sheet">
  {#if file}
    <div class="pic">{#if picUrl}<img src={picUrl} alt="The bill you chose" />{/if}
      <p class="hint" role="status">{status || (err ? '' : 'Check these against the bill.')} {#if reading || !err}<span>The picture stays on this device and isn’t saved.</span>{/if}</p></div>
  {:else}
    {#if Speech}
    <button type="button" class="mic" class:on={listening} onclick={() => (listening ? finish?.() : listen())}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3"/></svg>
      {listening ? 'Done' : rows.length ? 'Say more' : 'Start talking'}</button>
    {/if}
    <p class="hint" role="status">{status || (rows.length ? 'Check these, then press Add.' : Speech ? 'For example: “£12.50 at Tesco and £3 on the bus yesterday”.' : 'This browser can’t listen. Type it, or use the microphone on your keyboard.')}</p>
    <label class="field set"><span class="field-label" aria-hidden="true">What you spent</span>
      <textarea aria-label="What you spent" rows="2" maxlength="500" placeholder="£12.50 at Tesco and £3 on the bus yesterday" bind:value={text} readonly={listening} oninput={understand}></textarea></label>
    {#if Speech}<p class="hint">Your browser turns your voice into text, and may send the sound to its maker (such as Google or Apple) to do it. Setu never records or keeps it.</p>{/if}
  {/if}

  {#if err}<p class="err" role="alert">{err} {#if canRetry && !reading}<button type="button" class="lnk" onclick={() => { canRetry = false; read(); }}>Try again</button>{/if}</p>{/if}

  {#each rows as r, i (r.id)}
  {@const t = twin(r)}
  <fieldset>
    <legend class="vh">Spending {i + 1}</legend>
    <div class="line">
      <label class="field set amt"><span class="field-label" aria-hidden="true">Amount (£)</span><input aria-label="Amount in pounds" id={'q-' + r.id} type="number" inputmode="decimal" step="any" min="0" placeholder="0.00" bind:value={r.amt} oninput={() => (r.hint = '')} /></label>
      <label class="field set"><span class="field-label" aria-hidden="true">What for</span><input aria-label="What for" type="text" maxlength="60" placeholder="Optional" bind:value={r.note} /></label>
    </div>
    <div class="line">
      <label class="field set"><span class="field-label" aria-hidden="true">Category</span><select aria-label="Category" bind:value={r.cat}>{#each C as c}<option value={c.k}>{c.label}</option>{/each}</select></label>
      <label class="field set"><span class="field-label" aria-hidden="true">Date</span><input aria-label="Date" type="date" min={minDay} max={$today} bind:value={r.date} /></label>
    </div>
    {#if r.cat === 'invest'}<IsaPick bind:value={r.isa} amt={parseFloat(r.amt)} {missing} />{/if}
    {#if r.hint}<p class="hint warn">{r.hint}</p>{/if}
    {#if t}<p class="hint warn">You already have {gbp2(t.amt)}{t.note ? ` for ${t.note}` : ''} on {shortDate(t.date)}. Add it only if this is another one.</p>{/if}
    {#if rows.length > 1}<button type="button" class="lnk" onclick={() => drop(r.id)}>Remove this one</button>{/if}
  </fieldset>
  {/each}

  <div class="sheet-actions">
    <button type="button" class="btn btn-ghost btn-sm" onclick={() => onClose()}>Cancel</button>
    <button type="button" class="btn btn-primary" disabled={!rows.length || reading || listening} onclick={save}>{rows.length > 1 ? `Add ${rows.length}` : 'Add'}</button>
  </div>
</div>

<style>
  .quick-sheet { display: grid; gap: 14px; }
  .quick-sheet > p { margin: 0; }
  .hint { font-size: 13px; color: var(--text-2); line-height: 1.5; margin: 0; }
  .hint.warn { color: var(--ink); font-weight: 600; }
  .err { color: var(--neg-ink); font-size: 14px; }
  .mic { display: flex; align-items: center; justify-content: center; gap: 10px; min-height: 64px; border-radius: var(--r-md); background: var(--indigo); color: #fff; font-size: 17px; font-weight: 700; }
  .mic.on { background: #B91C1C; }
  .mic svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .mic:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  @media (prefers-reduced-motion: no-preference) { .mic.on svg { animation: beat 1s ease-in-out infinite alternate; } }
  @keyframes beat { to { transform: scale(1.25); } }
  .pic { display: flex; gap: 14px; align-items: center; min-height: 84px; }
  .pic img { width: 84px; height: 84px; object-fit: cover; object-position: top; border-radius: var(--r-sm); border: 1px solid var(--rule); flex: none; }
  .pic span { display: block; }
  fieldset { border: 1px solid var(--rule); border-radius: var(--r-md); padding: 12px; margin: 0; min-width: 0; display: grid; gap: 12px; }
  .line { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .line > * { min-width: 0; }
  textarea, input, select { width: 100%; min-width: 0; padding: 10px 12px; font: inherit; color: var(--ink); background: var(--bg); border: 1.5px solid var(--field-border); border-radius: var(--r-sm); }
  textarea { resize: vertical; }
  .amt input { font-weight: 700; }
  .lnk { justify-self: start; min-height: 36px; font-size: 14px; font-weight: 600; color: var(--accent-ink); text-decoration: underline; }
  .sheet-actions { display: flex; gap: 10px; align-items: center; justify-content: flex-end; }
</style>
