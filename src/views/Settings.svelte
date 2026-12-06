<script lang="ts">
  import { appState, fxRate } from '$lib/store';
  import { takeHome } from '$lib/finance';
  import { gbp, inrCompact } from '$lib/format';
  import type { UKItem, IndiaItem, AppState } from '$lib/types';

  // ---- Local mirror of profile fields ----
  // We keep a local draft and flush to store on blur / change
  $: p = $appState.profile ?? {} as NonNullable<AppState['profile']>;

  // Pay
  let salary    = '';
  let payday    = '25';
  let pension   = '';
  let scot      = false;

  // UK housing
  let rent      = '';
  let rentDay   = '1';

  // UK bills list
  let ukItems: UKItem[]   = [];

  // Spending budget
  let everyday  = '';

  // India
  let indiaOther = '';

  // Profile
  let name      = '';
  let moved     = '';

  // Track if profile was loaded (to avoid overwriting on first render)
  let loaded = false;

  $: if ($appState.profile && !loaded) {
    salary     = String(p.salary  ?? '');
    payday     = String(p.payday  ?? 25);
    pension    = String(p.pension ?? '');
    scot       = String(p.scot)   === 'true';
    rent       = String(p.rent    ?? '');
    rentDay    = String(p.rentDay ?? 1);
    ukItems    = JSON.parse(JSON.stringify(p.ukItems ?? []));
    everyday   = String(p.everyday ?? '');
    indiaOther = String(p.indiaOther ?? '');
    name       = p.name ?? '';
    moved      = p.moved ?? '';
    loaded = true;
  }

  // ---- Take-home preview ----
  $: salNum = parseFloat(salary) || 0;
  $: penNum = parseFloat(pension) || 5;
  $: th = salNum > 0 ? takeHome(salNum, penNum, scot) : null;

  // ---- Save helpers ----
  function save() {
    appState.patch(s => {
      if (!s.profile) return;
      s.profile.salary     = parseFloat(salary)     || 0;
      s.profile.payday     = parseInt(payday)        || 25;
      s.profile.pension    = pension === '' ? '' : (parseFloat(pension) || 5);
      s.profile.scot       = scot;
      s.profile.rent       = parseFloat(rent)        || 0;
      s.profile.rentDay    = parseInt(rentDay)       || 1;
      s.profile.everyday   = parseFloat(everyday)    || 0;
      s.profile.indiaOther = parseFloat(indiaOther)  || 0;
      s.profile.name       = name.trim();
      s.profile.moved      = moved;
      // ukItems — sync from local mirror
      s.profile.ukItems    = ukItems.filter(x => x.name.trim() && +x.amt > 0);
      ensureCatBudgets(s);
    });
    toast = 'Saved';
    setTimeout(() => { toast = ''; }, 2000);
  }

  function ensureCatBudgets(s: AppState) {
    const ev = s.profile?.everyday ?? 0;
    if (!s.cats) return;
    const splits = [0.4, 0.2, 0.15, 0.15, 0.1];
    s.cats = s.cats.map((c, i) => ({ ...c, budget: Math.round(ev * (splits[i] ?? 0.1)) }));
  }

  // ---- UK items CRUD ----
  let editingItem: UKItem | null = null;
  let editName = '';
  let editAmt  = '';
  let editDay  = '1';
  let editEvery: '1' | '3' | '6' | '12' = '1';
  let isNewItem = false;

  function uid() { return 'x' + Math.random().toString(36).slice(2, 9); }

  function openAddItem() {
    isNewItem = true;
    editingItem = { id: uid(), name: '', amt: 0, day: 1, from: '', every: 1 };
    editName  = '';
    editAmt   = '';
    editDay   = '1';
    editEvery = '1';
  }

  function openEditItem(item: UKItem) {
    isNewItem = false;
    editingItem = { ...item };
    editName  = item.name;
    editAmt   = String(item.amt);
    editDay   = String(item.day ?? 1);
    editEvery = String(item.every ?? 1) as '1'|'3'|'6'|'12';
  }

  function saveItem() {
    const a = parseFloat(editAmt);
    if (!editName.trim() || !(a > 0)) return;
    const updated: UKItem = {
      id:    editingItem!.id,
      name:  editName.trim(),
      amt:   a,
      day:   parseInt(editDay) || 1,
      every: parseInt(editEvery) as 1|3|6|12,
      from:  editingItem!.from,
    };
    if (isNewItem) {
      ukItems = [...ukItems, updated];
    } else {
      ukItems = ukItems.map(x => x.id === updated.id ? updated : x);
    }
    editingItem = null;
    save();
  }

  function deleteItem(id: string) {
    ukItems = ukItems.filter(x => x.id !== id);
    editingItem = null;
    save();
  }

  // ---- Toast ----
  let toast = '';

  // ---- Pay day options ----
  const dayOptions = Array.from({ length: 28 }, (_, i) => i + 1);
</script>

<main class="settings">
  <div class="page-header">
    <h1 class="page-title">Settings</h1>
    {#if toast}
    <span class="save-toast">{toast}</span>
    {/if}
  </div>

  <!-- ======= PAY ======= -->
  <section class="card settings-section">
    <div class="sec-header">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
           stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M3 10h18"/>
      </svg>
      <h2>Pay</h2>
    </div>

    <label class="field">
      <span>Annual salary (before tax)</span>
      <div class="adorn">
        <i>£</i>
        <input bind:value={salary} type="number" inputmode="decimal" step="any"
               placeholder="e.g. 55000" on:blur={save} />
      </div>
      {#if th}
      <span class="hint">≈ {gbp(th.month)}/month after tax{pension !== '' ? '' : ' (est. 5% pension)'}</span>
      {/if}
    </label>

    <div class="grid2">
      <label class="field">
        <span>Pay day</span>
        <select bind:value={payday} on:change={save}>
          {#each dayOptions as d}
          <option value={String(d)}>{d}{d === 1 ? 'st' : d === 2 ? 'nd' : d === 3 ? 'rd' : 'th'} of the month</option>
          {/each}
          <option value="last">Last working day</option>
        </select>
      </label>

      <label class="field">
        <span>Pension contribution</span>
        <div class="adorn suf">
          <input bind:value={pension} type="number" inputmode="decimal" step="any"
                 placeholder="5" on:blur={save} />
          <i>%</i>
        </div>
      </label>
    </div>

    <div class="toggle-row">
      <span>I live in Scotland (different income tax)</span>
      <button
        class="toggle"
        class:on={scot}
        role="switch"
        aria-checked={scot}
        aria-label="Scotland income tax rates"
        on:click={() => { scot = !scot; save(); }}
      >
        <span class="thumb"></span>
      </button>
    </div>
  </section>

  <!-- ======= HOUSING ======= -->
  <section class="card settings-section">
    <div class="sec-header">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
           stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M4 11l8-6 8 6v8H4z"/><path d="M10 19v-5h4v5"/>
      </svg>
      <h2>Housing</h2>
    </div>

    <div class="grid2">
      <label class="field">
        <span>Monthly rent</span>
        <div class="adorn">
          <i>£</i>
          <input bind:value={rent} type="number" inputmode="decimal" step="any"
                 placeholder="0" on:blur={save} />
        </div>
      </label>

      <label class="field">
        <span>Rent due on day</span>
        <select bind:value={rentDay} on:change={save}>
          {#each dayOptions as d}
          <option value={String(d)}>{d}{d === 1 ? 'st' : d === 2 ? 'nd' : d === 3 ? 'rd' : 'th'}</option>
          {/each}
        </select>
      </label>
    </div>
  </section>

  <!-- ======= UK BILLS ======= -->
  <section class="card settings-section">
    <div class="sec-header">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
           stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/>
        <rect x="9" y="3" width="6" height="4" rx="1"/>
        <path d="M9 12h6M9 16h4"/>
      </svg>
      <h2>UK bills</h2>
    </div>

    {#if ukItems.length > 0}
    <div class="items-list">
      {#each ukItems as item}
      <button class="item-li" on:click={() => openEditItem(item)}>
        <span class="item-li-name">{item.name}</span>
        <span class="item-li-right">
          <span class="item-li-amt">
            £{(+item.amt).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            {#if item.every > 1}<span class="freq-tag">/{item.every === 3 ? 'qtr' : item.every === 6 ? '6mo' : 'yr'}</span>{:else}<span class="freq-tag">/mo</span>{/if}
          </span>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
               stroke-linecap="round" stroke-linejoin="round" class="chev-icon">
            <path d="M9 18l6-6-6-6"/>
          </svg>
        </span>
      </button>
      {/each}
    </div>
    {:else}
    <p class="empty-hint">No bills added yet. Add council tax, utilities, subscriptions…</p>
    {/if}

    <button class="add-item-btn" on:click={openAddItem}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"
           stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 5v14M5 12h14"/>
      </svg>
      Add a bill
    </button>
  </section>

  <!-- ======= SPENDING BUDGET ======= -->
  <section class="card settings-section">
    <div class="sec-header">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
           stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M5 8h14l-1 12H6z"/><path d="M9 8a3 3 0 0 1 6 0"/>
      </svg>
      <h2>Spending budget</h2>
    </div>

    <label class="field">
      <span>Monthly spending budget</span>
      <div class="adorn">
        <i>£</i>
        <input bind:value={everyday} type="number" inputmode="decimal" step="any"
               placeholder="e.g. 600" on:blur={save} />
      </div>
      <span class="hint">Food, travel, eating out and shopping. Split between categories automatically.</span>
    </label>
  </section>

  <!-- ======= INDIA ======= -->
  <section class="card settings-section">
    <div class="sec-header">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
           stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M7 5h10M7 9h10M9 5c4 0 6 1.5 6 4s-2 4-6 4l6 6"/>
      </svg>
      <h2>India</h2>
    </div>

    <label class="field">
      <span>Payments in India per month</span>
      <div class="adorn">
        <i>₹</i>
        <input bind:value={indiaOther} type="number" inputmode="decimal" step="any"
               placeholder="0" on:blur={save} />
      </div>
      {#if parseFloat(indiaOther) > 0}
      <span class="hint">≈ {gbp(parseFloat(indiaOther) / $fxRate)}/month at today's rate</span>
      {/if}
      <span class="hint">Money sent home, insurance, phone bills. Not loans or SIPs.</span>
    </label>
  </section>

  <!-- ======= PROFILE ======= -->
  <section class="card settings-section">
    <div class="sec-header">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
           stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="12" cy="8" r="4"/>
        <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/>
      </svg>
      <h2>Profile</h2>
    </div>

    <div class="grid2">
      <label class="field">
        <span>Your name</span>
        <input bind:value={name} type="text" placeholder="Optional"
               maxlength="40" on:blur={save} />
      </label>

      <label class="field">
        <span>Date you moved to the UK</span>
        <input bind:value={moved} type="date" on:blur={save} />
      </label>
    </div>
  </section>

  <!-- ======= ADVANCED ======= -->
  <section class="card settings-section">
    <div class="sec-header">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
           stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="3"/>
        <path d="M19.07 4.93l-1.41 1.41M4.93 4.93l1.41 1.41M4.93 19.07l1.41-1.41M19.07 19.07l-1.41-1.41M20 12h2M2 12h2M12 20v2M12 2v2"/>
      </svg>
      <h2>Advanced</h2>
    </div>
    <p class="hint" style="margin-bottom:12px">
      Debts, goals, retirement planning, wealth tracking and data export are in the full settings.
    </p>
    <a href="/setu/" class="btn btn-ghost" target="_self" style="display:inline-flex;align-items:center;gap:6px">
      Open full settings →
    </a>
  </section>

  <!-- Spacer for bottom nav -->
  <div style="height: calc(var(--nav-h) + var(--safe-b) + 24px)"></div>
</main>

<!-- Edit bill sheet -->
{#if editingItem}
<div class="sheet-backdrop" on:click|self={() => editingItem = null} role="presentation">
  <div class="sheet" role="dialog" aria-modal="true" aria-label={isNewItem ? 'Add a bill' : 'Edit ' + editName}>
    <div class="sheet-handle"></div>
    <h2 class="sheet-title">{isNewItem ? 'Add a bill' : 'Edit bill'}</h2>

    <label class="field">
      <span>Bill name</span>
      <input bind:value={editName} type="text" placeholder="e.g. Council Tax, Netflix"
             maxlength="40" />
    </label>

    <label class="field">
      <span>Amount</span>
      <div class="adorn">
        <i>£</i>
        <input bind:value={editAmt} type="number" inputmode="decimal" step="any" placeholder="0" />
      </div>
    </label>

    <div class="grid2">
      <label class="field">
        <span>Due on day</span>
        <select bind:value={editDay}>
          {#each dayOptions as d}
          <option value={String(d)}>{d}{d === 1 ? 'st' : d === 2 ? 'nd' : d === 3 ? 'rd' : 'th'}</option>
          {/each}
        </select>
      </label>

      <label class="field">
        <span>Frequency</span>
        <select bind:value={editEvery}>
          <option value="1">Monthly</option>
          <option value="3">Quarterly</option>
          <option value="6">Every 6 months</option>
          <option value="12">Annual</option>
        </select>
      </label>
    </div>

    <div class="acts">
      {#if !isNewItem}
      <button class="btn btn-ghost btn-sm del-btn" on:click={() => deleteItem(editingItem!.id)}>Delete</button>
      {/if}
      <button class="btn btn-ghost btn-sm" on:click={() => editingItem = null}>Cancel</button>
      <button class="btn btn-primary"
              disabled={!editName.trim() || !(parseFloat(editAmt) > 0)}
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
    max-width: 560px;
    margin: 0 auto;
    width: 100%;
    padding: 0 12px;
  }

  .page-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 20px 4px 12px;
  }

  .page-title {
    font-size: 22px;
    font-weight: 800;
    color: var(--ink);
    letter-spacing: -.02em;
  }

  .save-toast {
    font-size: 13px;
    font-weight: 600;
    color: var(--mint);
    animation: fade-out 2s ease forwards;
  }

  @keyframes fade-out {
    0%   { opacity: 1; }
    70%  { opacity: 1; }
    100% { opacity: 0; }
  }

  /* Section card */
  .settings-section {
    padding: 18px;
    margin-bottom: 12px;
  }

  .sec-header {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 16px;
  }

  .sec-header svg {
    width: 18px; height: 18px;
    color: var(--indigo);
    flex-shrink: 0;
  }

  .sec-header h2 {
    font-size: 15px;
    font-weight: 700;
    color: var(--ink);
    margin: 0;
  }

  /* Grid */
  .grid2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }

  /* Hint text */
  .hint {
    display: block;
    font-size: 12px;
    color: var(--faint);
    margin-top: 5px;
    line-height: 1.5;
  }

  /* Toggle switch */
  .toggle-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 0 2px;
    gap: 12px;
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

  /* Items list */
  .items-list {
    border: 1.5px solid var(--rule);
    border-radius: var(--r-md);
    overflow: hidden;
    margin-bottom: 10px;
  }

  .item-li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 13px 14px;
    border-bottom: 1px solid var(--rule);
    background: none;
    width: 100%; text-align: left;
    cursor: pointer;
    transition: background .1s;
    gap: 10px;
  }
  .item-li:last-child { border-bottom: none; }
  .item-li:hover { background: var(--bg); }

  .item-li-name { font-size: 14px; font-weight: 500; color: var(--ink); }
  .item-li-right { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .item-li-amt { font-size: 14px; font-weight: 600; color: var(--soft); }
  .freq-tag { font-size: 11px; color: var(--faint); font-weight: 400; }
  .chev-icon { width: 16px; height: 16px; color: var(--faint); }

  .empty-hint {
    font-size: 13px;
    color: var(--soft);
    margin-bottom: 12px;
    line-height: 1.5;
  }

  .add-item-btn {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 14px;
    font-weight: 600;
    color: var(--indigo);
    background: none;
    border: 1.5px dashed var(--indigo);
    border-radius: var(--r-md);
    padding: 10px 16px;
    width: 100%;
    cursor: pointer;
    transition: background .1s;
  }
  .add-item-btn:hover { background: var(--t-indigo); }
  .add-item-btn svg { width: 16px; height: 16px; }

  /* ---- Bill edit sheet ---- */
  .sheet-backdrop {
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
    padding: 12px 20px 0;
    padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 24px);
    width: 100%;
    max-width: 560px;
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

  .acts {
    display: flex;
    gap: 10px;
    align-items: center;
    padding: 12px 0 0;
  }

  .del-btn { color: #EF4444; margin-right: auto; }
</style>
