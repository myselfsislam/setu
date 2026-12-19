<script lang="ts">
  import { bottomSheet } from '$lib/actions/bottomSheet';
  import { appState, fxRate } from '$lib/store';
  import { takeHome, isScot, indiaItemsOf, setIndiaTotal } from '$lib/finance';
  import { gbp, mLabel } from '$lib/format';
  import { dueIn, monthKey, payDay, shiftKey } from '$lib/daily';
  import { today } from '$lib/clock';
  import type { UKItem, AppState, Profile } from '$lib/types';
  import Field from '../components/Field.svelte';
  import SecHeader from '../components/SecHeader.svelte';
  import BackupCard from '../components/BackupCard.svelte';
  import { hasData } from '$lib/backup';

  // Fresh device: show restore first so existing users get their data back before typing anything
  const emptyAtOpen = !hasData($appState);

  // What the fields show. Only fields the person changed are written, so newer data from another tab or the old app stays.
  const str = (v: unknown) => String(v ?? '');
  function read(p: Partial<Profile>) {
    const inTotal = indiaItemsOf(p as Profile).filter(x => x.kind !== 'invest').reduce((t, x) => t + (+x.amt || 0), 0);
    return {
      salary: str(p.salary), payday: String(payDay($appState)), pension: str(p.pension), scot: isScot(p as Profile), rent: str(p.rent),
      rentDay: str(p.rentDay ?? 1), everyday: str(p.everyday), india: inTotal ? String(inTotal) : '', name: p.name ?? '', moved: p.moved ?? '',
    };
  }
  let F = read(p0()), shown = { ...F };
  function p0() { return $appState.profile ?? {}; }
  const changed = (k: keyof typeof F) => F[k] !== shown[k];
  const dirty = () => (Object.keys(F) as (keyof typeof F)[]).some(changed);
  /** Follows the saved data, except while something typed here isn't saved yet. */
  function follow(_: AppState) { if (!dirty()) { F = read(p0()); shown = { ...F }; } }
  $: follow($appState);
  $: ukItems = itemsOf(p0(), $appState);

  // Live take-home preview. A cleared number field gives null, not ''
  const noPension = (v: string | null) => v == null || v === '';
  $: salNum = parseFloat(F.salary)  || 0;
  $: penNum = noPension(F.pension) ? 5 : parseFloat(F.pension) || 0;
  $: th = salNum > 0 ? takeHome(salNum, penNum, F.scot) : null;

  // ---- Persist ----
  let toast = '';
  function saved() {
    toast = 'Saved';
    setTimeout(() => { toast = ''; }, 2000);
  }
  // Leaving an unchanged field saves nothing, so a first visit has no profile until something is entered.
  function save() {
    if (!dirty()) return;
    const n = (v: string) => parseFloat(v) || 0;
    appState.patch(s => {
      const all = !s.profile, p = (s.profile ??= {}), on = (k: keyof typeof F) => all || changed(k);
      for (const k of ['salary', 'rent', 'everyday'] as const) if (on(k)) p[k] = n(F[k]);
      for (const k of ['payday', 'rentDay'] as const) if (on(k)) p[k] = n(F[k]) || 1;
      for (const k of ['name', 'moved'] as const) if (on(k)) p[k] = F[k].trim();
      if (on('pension')) p.pension = noPension(F.pension) ? '' : n(F.pension);
      if (on('scot')) p.scot = F.scot;
      if (on('india')) {
        setIndiaTotal(p, n(F.india));   // reads the old totals, so it comes before they change
        p.indiaOther = p.india = n(F.india);
      }
      if (all) saveBills(p, []);
      shown = { ...F };
    });
    saved();
  }

  // Old profiles had one bills total and no list, as ensureUkItems() in the old app handles
  function itemsOf(p: Partial<Profile>, _?: AppState): UKItem[] {
    return p.ukItems?.length ? p.ukItems : p.bills! > 0 ? [{ id: 'bills', name: 'Bills', amt: +p.bills!, day: 1, from: '', every: 1 }] : [];
  }
  function saveBills(p: Profile, list: UKItem[]) {
    p.ukItems = list.filter(x => x.name?.trim() && +x.amt > 0);
    p.bills = p.ukItems.reduce((t, x) => t + (+x.amt || 0) / (x.every || 1), 0);   // the old app's total
  }
  /** Changes the latest saved list, not the one on screen. */
  function changeBills(fn: (list: UKItem[]) => UKItem[]) {
    appState.patch(s => { const p = (s.profile ??= {}); saveBills(p, fn(itemsOf(p))); });
    editingItem = null;
    saved();
  }

  // ---- UK bills CRUD ----
  let editingItem: UKItem | null = null;
  let editName  = '';
  let editAmt   = '';
  let editDay   = '1';
  let editEvery: '1' | '3' | '6' | '12' = '1';
  let isNewItem = false;

  // Quarterly and yearly bills: the calendar month they're next taken. Stored as the pay month that date falls in.
  let editMonth = '';
  $: thisMonth = $today.slice(0, 7);
  const payMonth = (month: string, day: number) => monthKey($appState, `${month}-${String(day).padStart(2, '0')}`);
  function nextCharge(item: UKItem): string {
    if (!item.from || +item.every === 1) return '';
    let m = dueIn($appState, item.from, +(item.day ?? 1)).slice(0, 7);
    while (m < thisMonth) m = shiftKey(m, +item.every);
    return m;
  }
  /** Keeps the original start when the cycle hasn't moved, so earlier months still show the bill. */
  function fromFor(item: UKItem, every: number, day: number): string {
    if (every === 1) return +item.every === 1 ? item.from ?? '' : '';
    const key = payMonth(editMonth, day);
    if (item.from && +item.every === every && item.from <= key) {
      let k = item.from;
      while (k < key) k = shiftKey(k, every);
      if (k === key) return item.from;
    }
    return key;
  }

  const uid = () => 'x' + Math.random().toString(36).slice(2, 9);

  function openAddItem() {
    isNewItem = true;
    editingItem = { id: uid(), name: '', amt: 0, day: 1, from: '', every: 1 };
    editName = ''; editAmt = ''; editDay = '1'; editEvery = '1'; editMonth = '';
  }

  function openEditItem(item: UKItem) {
    isNewItem = false;
    editingItem = { ...item };
    editName  = item.name;
    editAmt   = String(item.amt);
    editDay   = String(item.day ?? 1);
    editEvery = String(item.every ?? 1) as '1'|'3'|'6'|'12';
    editMonth = nextCharge(item);
  }

  function saveItem() {
    const a = parseFloat(editAmt);
    if (!editName.trim() || !(a > 0) || (editEvery !== '1' && !editMonth)) return;
    const updated: UKItem = {
      id:    editingItem!.id,
      name:  editName.trim(),
      amt:   a,
      day:   parseInt(editDay)   || 1,
      every: parseInt(editEvery) as 1|3|6|12,
      from:  fromFor(editingItem!, parseInt(editEvery), parseInt(editDay) || 1),
    };
    changeBills(list => (list.some(x => x.id === updated.id) ? list.map(x => (x.id === updated.id ? updated : x)) : [...list, updated]));
  }

  function deleteItem(id: string) {
    changeBills(list => list.filter(x => x.id !== id));
  }
</script>

<main class="settings" id="main" tabindex="-1">
  <div class="page-header">
    {#if toast}<span class="save-toast">{toast}</span>{/if}
  </div>

  {#if emptyAtOpen}<BackupCard />{/if}

  <!-- ======= PAY ======= -->
  <section class="card settings-section">
    <SecHeader title="Pay" d="M5.5 6h13A2.5 2.5 0 0 1 21 8.5v7a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 15.5v-7A2.5 2.5 0 0 1 5.5 6zM3 10h18" />

    <Field label="Annual salary (before tax)" bind:value={F.salary} placeholder="55 000" on:blur={save}>
      {#if th}
      <span class="hint">≈ {gbp(th.month)}/month take-home{!noPension(F.pension) ? '' : ' (est. 5% pension)'}</span>
      {/if}
    </Field>

    <div class="row2">
      <Field label="Pay day" day=" of the month" bind:value={F.payday} on:change={save} />

      <Field label="Pension" sym="%" placeholder="5" bind:value={F.pension} on:blur={save} />
    </div>

    <div class="toggle-row">
      <span>I live in Scotland</span>
      <button
        class="toggle" class:on={F.scot}
        role="switch" aria-checked={F.scot}
        aria-label="Scotland income tax rates"
        on:click={() => { F.scot = !F.scot; save(); }}
      ><span class="thumb"></span></button>
    </div>
  </section>

  <!-- ======= HOUSING ======= -->
  <section class="card settings-section">
    <SecHeader title="Housing" d="M4 11l8-6 8 6v8H4zM10 19v-5h4v5" />

    <div class="row2">
      <Field label="Monthly rent" bind:value={F.rent} on:blur={save} />

      <Field label="Due on day" day=" " bind:value={F.rentDay} on:change={save} />
    </div>
  </section>

  <!-- ======= UK BILLS ======= -->
  <section class="card settings-section">
    <SecHeader title="UK bills" d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M10 3h4a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM9 12h6M9 16h4" />

    {#if ukItems.length > 0}
    <div class="items-list">
      {#each ukItems as item}
      <button class="item-row" on:click={() => openEditItem(item)}>
        <span class="item-name">{item.name}</span>
        <span class="item-right">
          <span class="item-amt">£{(+item.amt).toFixed(2)}</span>
          <span class="item-freq">{item.every === 1 ? '/mo' : item.every === 3 ? '/qtr' : item.every === 6 ? '/6mo' : '/yr'}</span>
          <svg viewBox="0 0 24 24" class="chev" aria-hidden="true">
            <path d="M9 18l6-6-6-6"/>
          </svg>
        </span>
      </button>
      {/each}
    </div>
    {:else}
    <p class="empty-hint">No bills yet — add council tax, utilities, subscriptions…</p>
    {/if}

    <button class="add-btn" on:click={openAddItem}>
      <svg viewBox="0 0 24 24" stroke-width="2.5" aria-hidden="true">
        <path d="M12 5v14M5 12h14"/>
      </svg>
      Add a bill
    </button>
  </section>

  <!-- ======= SPENDING BUDGET ======= -->
  <section class="card settings-section">
    <SecHeader title="Spending budget" d="M5 8h14l-1 12H6zM9 8a3 3 0 0 1 6 0" />

    <Field label="Monthly spending budget" placeholder="600" bind:value={F.everyday} on:blur={save}>
      <span class="hint">Food, travel, eating out, shopping — split across categories automatically.</span>
    </Field>
  </section>

  <!-- ======= INDIA ======= -->
  <section class="card settings-section">
    <SecHeader title="India" d="M7 5h10M7 9h10M9 5c4 0 6 1.5 6 4s-2 4-6 4l6 6" />

    <Field label="Monthly payments in India" sym="₹" bind:value={F.india} on:blur={save}>
      {#if parseFloat(F.india) > 0}
      <span class="hint">≈ {gbp(parseFloat(F.india) / $fxRate)}/month at today's rate</span>
      {/if}
      <span class="hint">Money sent home, insurance, phone bills — not loans or SIPs.</span>
    </Field>
  </section>

  <!-- ======= PROFILE ======= -->
  <section class="card settings-section">
    <SecHeader title="Profile" d="M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8M4 20c0-4 3.6-7 8-7s8 3 8 7" />

    <div class="row2">
      <div class="field set">
        <span class="field-label">Your name</span>
        <input aria-label="Your name" bind:value={F.name} type="text" placeholder="Optional"
               maxlength="40" on:blur={save} />
      </div>

      <div class="field set">
        <span class="field-label">Date you moved to the UK</span>
        <input aria-label="Date you moved to the UK" bind:value={F.moved} type="date" on:blur={save} />
      </div>
    </div>
  </section>

  {#if !emptyAtOpen}<BackupCard />{/if}

  <!-- ======= ADVANCED ======= -->
  <section class="card settings-section">
    <SecHeader title="Advanced" d="M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M19.07 4.93l-1.41 1.41M4.93 4.93l1.41 1.41M4.93 19.07l1.41-1.41M19.07 19.07l-1.41-1.41M20 12h2M2 12h2M12 20v2M12 2v2" />
    <p class="hint" style="margin-bottom:14px">
      Debts, goals, retirement planning, wealth tracking and data export are in the full settings.
    </p>
    <a href="/setu/legacy.html" class="btn btn-ghost btn-sm" target="_self">
      Open full settings →
    </a>
  </section>
  <p class="footer-note"><a href="privacy.html">Privacy</a> · <a href="support.html">Support</a></p>

  <div class="nav-space"></div>
</main>

<!-- ======= BILL EDIT SHEET ======= -->
{#if editingItem}
<div class="backdrop" use:bottomSheet={() => editingItem = null} on:click|self={() => editingItem = null} role="presentation">
  <div class="sheet" role="dialog" aria-modal="true"
       aria-label={isNewItem ? 'Add a bill' : 'Edit ' + editName}>
    <div class="sheet-handle"></div>
    <h2 class="sheet-title">{isNewItem ? 'Add a bill' : 'Edit bill'}</h2>

    <div class="field set">
      <span class="field-label">Bill name</span>
      <input aria-label="Bill name" bind:value={editName} type="text" placeholder="e.g. Council Tax, Netflix"
             maxlength="40" />
    </div>

    <div style="margin-top:14px"><Field label="Amount" bind:value={editAmt} /></div>

    <div class="row2" style="margin-top:14px">
      <Field label="Due on day" day=" " bind:value={editDay} />

      <div class="field set">
        <span class="field-label">Frequency</span>
        <select aria-label="Frequency" bind:value={editEvery}>
          <option value="1">Monthly</option>
          <option value="3">Quarterly</option>
          <option value="6">Every 6 months</option>
          <option value="12">Annual</option>
        </select>
      </div>
    </div>

    {#if editEvery !== '1'}
    <div class="field set" style="margin-top:14px">
      <label class="field-label" for="bill-month">Next taken in</label>
      <select id="bill-month" bind:value={editMonth}>
        <option value="" disabled>Choose a month</option>
        {#each Array.from({ length: 13 }, (_, i) => shiftKey(thisMonth, i)) as m}
        <option value={m}>{mLabel(m)}</option>
        {/each}
      </select>
      <span class="hint">Setu counts this bill only in the months it’s taken.</span>
    </div>
    {/if}

    <div class="sheet-actions">
      {#if !isNewItem}
      <button class="btn btn-sm del-btn" on:click={() => deleteItem(editingItem!.id)}>Delete</button>
      {/if}
      <button class="btn btn-ghost btn-sm" on:click={() => editingItem = null}>Cancel</button>
      <button class="btn btn-primary"
              disabled={!editName.trim() || !(parseFloat(editAmt) > 0) || (editEvery !== '1' && !editMonth)}
              on:click={saveItem}>
        {isNewItem ? 'Add' : 'Save'}
      </button>
    </div>
  </div>
</div>
{/if}

<style>
  .settings {
    flex: 1;
    max-width: 540px;
    margin: 0 auto;
    width: 100%;
    padding: 0 16px;
  }

  /* ---- Header ---- */
  .page-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 20px 0 10px;
  }
  .save-toast {
    font-size: 13px;
    font-weight: 600;
    color: var(--mint);
    animation: fade-out 2s ease forwards;
  }
  @keyframes fade-out {
    0%, 70% { opacity: 1; }
    100%     { opacity: 0; }
  }

  /* ---- Section card ---- */
  .settings-section {
    padding: 16px 18px;
    margin-bottom: 12px;
  }

  /* ---- Field ---- */
  :global(.field.set) {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  :global(.field-label.field-label) {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--soft);
    letter-spacing: 0.01em;
    text-transform: uppercase;
  }
  /* shared with components/Field.svelte; doubled class = the weight these had when scoped */
  :global(.field.set input), :global(.field.set select) {
    width: 100%;
    padding: 11px 14px;
    border: 1.5px solid var(--rule);
    border-radius: var(--r-sm);
    background: var(--bg);
    color: var(--ink);
    font: inherit;
    font-size: 15px;
    transition: border-color .15s;
    -webkit-appearance: none;
  }
  :global(.field.set input:focus), :global(.field.set select:focus) {
    outline: none;
    border-color: var(--indigo);
  }

  .hint {
    display: block;
    font-size: 12px;
    color: var(--faint);
    line-height: 1.5;
  }

  /* ---- Adorned input (£ / % prefix / suffix) ---- */
  :global(.field.set .adorn) {
    position: relative;
    display: flex;
    align-items: stretch;
  }
  :global(.field.set .adorn input) {
    padding-left: 30px;
  }
  :global(.field.set .adorn-sym) {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    left: 11px;
    font-size: 15px;
    color: var(--soft);
    pointer-events: none;
    z-index: 1;
    font-style: normal;
    line-height: 1;
  }
  :global(.field.set .adorn.suf .adorn-sym) {
    left: auto;
    right: 11px;
  }
  :global(.field.set .adorn.suf input) {
    padding-left: 14px;
    padding-right: 30px;
  }

  /* ---- Two-column row ---- */
  .row2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  @media (max-width: 360px) {
    .row2 { grid-template-columns: 1fr; }
  }

  /* ---- Scotland toggle ---- */
  .toggle-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 0 2px;
    font-size: 14px;
    color: var(--ink);
  }
  .toggle {
    width: 44px; height: 26px;
    border-radius: 13px;
    background: var(--rule);
    position: relative;
    flex-shrink: 0;
    transition: background .2s;
    cursor: pointer;
    border: none;
    padding: 0;
  }
  .toggle.on { background: var(--indigo); }
  .thumb {
    display: block;
    width: 20px; height: 20px;
    border-radius: 50%;
    background: #fff;
    position: absolute;
    top: 3px; left: 3px;
    transition: transform .2s;
    box-shadow: 0 1px 4px rgba(0,0,0,.2);
  }
  .toggle.on .thumb { transform: translateX(18px); }

  /* ---- Bills list ---- */
  .items-list {
    border: 1.5px solid var(--rule);
    border-radius: var(--r-md);
    overflow: hidden;
    margin-bottom: 12px;
  }
  .item-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 12px 14px;
    border-bottom: 1px solid var(--rule);
    background: none;
    width: 100%;
    text-align: left;
    cursor: pointer;
    transition: background .1s;
  }
  .item-row:last-child { border-bottom: none; }
  .item-row:active { background: var(--bg); }
  .item-name  { font-size: 14px; font-weight: 500; color: var(--ink); }
  .item-right { display: flex; align-items: center; gap: 2px; flex-shrink: 0; }
  .item-amt   { font-size: 14px; font-weight: 600; color: var(--soft); }
  .item-freq  { font-size: 12px; color: var(--faint); margin-right: 4px; }
  .chev       { width: 16px; height: 16px; color: var(--faint); }

  .empty-hint {
    font-size: 13px;
    color: var(--faint);
    margin-bottom: 12px;
    line-height: 1.5;
  }

  .add-btn {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
    font-weight: 600;
    color: var(--indigo);
    background: var(--t-indigo);
    border: none;
    border-radius: var(--r-sm);
    padding: 11px 16px;
    width: 100%;
    cursor: pointer;
    transition: opacity .1s;
  }
  .add-btn:active { opacity: .8; }
  .add-btn svg { width: 16px; height: 16px; flex-shrink: 0; }

  /* ---- Bill sheet ---- */
  .backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0,0,0,.45);
    z-index: 100;
    display: flex;
    align-items: flex-end;
    animation: fade-in .15s ease;
  }
  @keyframes fade-in {
    from { opacity: 0; } to { opacity: 1; }
  }
  .sheet {
    background: var(--card);
    border-radius: 24px 24px 0 0;
    padding: 12px 20px;
    padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 24px);
    width: 100%;
    max-width: 540px;
    margin: 0 auto;
    animation: slide-up .22s cubic-bezier(.32,0,.67,0);
  }
  @keyframes slide-up {
    from { transform: translateY(60%); } to { transform: translateY(0); }
  }
  .sheet-handle {
    width: 36px; height: 4px;
    border-radius: 2px;
    background: var(--rule);
    margin: 0 auto 16px;
  }
  .sheet-title {
    font-size: 17px;
    font-weight: 700;
    color: var(--ink);
    margin-bottom: 20px;
  }
  .sheet-actions {
    display: flex;
    gap: 10px;
    align-items: center;
    padding: 16px 0 0;
  }
  .del-btn {
    color: #EF4444;
    background: #FEF2F2;
    margin-right: auto;
  }
</style>
