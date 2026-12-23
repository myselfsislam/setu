<script lang="ts">
  import { appState, openSheet, syncOn, syncStatus } from '$lib/store';
  import { takeHome, isScot, indiaItemsOf } from '$lib/finance';
  import { scaleBudgets } from '$lib/categories';
  import { hasLoan, LOAN_NAMES, loansOf } from '$lib/loans';
  import { gbp, gbp2, priv } from '$lib/format';
  import { monthKey, payDay } from '$lib/daily';
  import { today } from '$lib/clock';
  import type { AppState, MoneyForm, Profile, UKItem } from '$lib/types';
  import Field from '../components/Field.svelte';
  import ItemList from '../components/ItemList.svelte';
  import SecHeader from '../components/SecHeader.svelte';
  import BackupCard from '../components/BackupCard.svelte';
  import { hasData } from '$lib/backup';

  // Fresh device: show restore first so existing users get their data back before typing anything
  const emptyAtOpen = !hasData($appState);

  // What the fields show. Only fields the person changed are written, so newer data from another tab or the old app stays.
  const str = (v: unknown) => String(v ?? '');
  function read(p: Partial<Profile>) {
    return {
      salary: str(p.salary), payday: String(payDay($appState)), pension: str(p.pension), scot: isScot(p as Profile), rent: str(p.rent),
      rentDay: str(p.rentDay ?? 1), everyday: str(p.everyday), inBalance: str(p.inBalance || ''), name: p.name ?? '', moved: p.moved ?? '',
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
      if (on('everyday')) scaleBudgets(s, p.everyday!);
      if (changed('inBalance')) { p.inBalance = n(F.inBalance); p.inBalAt = $today; }
      if (all) { p.ukItems = []; p.bills = 0; }
      // A rent already ticked as paid this month takes the new amount, as repriceTicks() does for bills
      const paid = s.pay?.[monthKey(s, $today)]?.rent;
      if (paid?.amt && on('rent')) paid.amt = p.rent;
      shown = { ...F };
    });
    saved();
  }

  /** Old profiles had one bills total and no list, as ensureUkItems() in the old app handles */
  function itemsOf(p: Partial<Profile>, _?: AppState): UKItem[] {
    return p.ukItems?.length ? p.ukItems : p.bills! > 0 ? [{ id: 'bills', name: 'Bills', amt: +p.bills!, day: 1, from: '', every: 1 }] : [];
  }
  const inrF = (n: unknown) => '₹' + priv((+n! || 0).toLocaleString('en-IN'));
  const money = (title: string, form: MoneyForm, id?: string) => () => openSheet('money', title, { form, id });
  $: inItems = indiaItemsOf(p0() as Profile).filter(x => $appState && +x.amt > 0);
  $: loans = [
    ...Object.entries(loansOf($appState.profile ?? {})).filter(([, x]) => hasLoan(x)).map(([k, x]) => ({ name: x.name?.trim() || LOAN_NAMES[k] || k, amt: inrF(x.emi), open: money('Edit loan', 'loan', k) })),
    ...($appState.profile?.ukDebts ?? []).filter(Boolean).map(x => ({ name: x.name || 'UK debt', amt: gbp(+x.pay! || 0), open: money('Edit debt', 'debt', x.id) })),
  ];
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

    <ItemList empty="No bills yet — add council tax, utilities, subscriptions…" add="Add a bill" onAdd={money('Add a bill', 'bill')}
      rows={ukItems.map(x => ({ name: x.name, amt: gbp2(+x.amt), freq: x.every === 3 ? '/qtr' : x.every === 6 ? '/6mo' : x.every === 12 ? '/yr' : '/mo', open: money('Edit bill', 'bill', x.id) }))} />
  </section>

  <!-- ======= SPENDING BUDGET ======= -->
  <section class="card settings-section">
    <SecHeader title="Spending budget" d="M5 8h14l-1 12H6zM9 8a3 3 0 0 1 6 0" />

    <Field label="Monthly spending budget" placeholder="600" bind:value={F.everyday} on:blur={save}>
      <span class="hint">Food, travel, eating out, shopping — split across categories automatically.</span>
    </Field>
    <button class="btn btn-ghost btn-sm" style="margin-top:12px" on:click={money('Category budgets', 'budgets')}>Set each category →</button>
  </section>

  <!-- ======= INDIA ======= -->
  <section class="card settings-section">
    <SecHeader title="India" d="M7 5h10M7 9h10M9 5c4 0 6 1.5 6 4s-2 4-6 4l6 6" />

    <ItemList empty="Nothing yet — add money for family, insurance, phone bills, SIPs…" add="Add an India payment" onAdd={money('Add an India payment', 'india')}
      rows={inItems.map(x => ({ name: x.name, amt: inrF(x.amt), open: money('Edit payment', 'india', x.id) }))} />
    <div style="margin-top:14px"><Field label="Balance in your Indian account (optional)" sym="₹" bind:value={F.inBalance} on:blur={save} /></div>
  </section>

  <!-- ======= LOANS ======= -->
  <section class="card settings-section">
    <SecHeader title="Loans and cards" d="M3 6h18v12H3zM3 10h18M7 15h4" />
    <ItemList rows={loans} empty="Nothing yet — add what you owe in the UK or India." add="Add a loan or card" onAdd={money('Add a loan or card', 'loan')} />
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

  <!-- ======= ACCOUNT ======= -->
  <section class="card settings-section">
    <SecHeader title="Account and sync" d="M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5" />
    <p class="hint" style="margin-bottom:14px">{$syncOn ? $syncStatus.text : 'Optional. See the same data on your phone and computer, encrypted so only you can read it.'}</p>
    <button class="btn btn-tonal btn-sm" on:click={() => openSheet('account', 'Your account')}>{$syncOn ? 'Manage account' : 'Sign in or create account'}</button>
  </section>

  {#if !emptyAtOpen}<BackupCard />{/if}

  <!-- ======= ADVANCED ======= -->
  <section class="card settings-section">
    <SecHeader title="Advanced" d="M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M19.07 4.93l-1.41 1.41M4.93 4.93l1.41 1.41M4.93 19.07l1.41-1.41M19.07 19.07l-1.41-1.41M20 12h2M2 12h2M12 20v2M12 2v2" />
    <p class="hint" style="margin-bottom:14px">
      Goals, retirement planning and the moving checklist aren’t here yet. Anything you saved for them is kept.
    </p>
    <button class="btn btn-ghost btn-sm" on:click={money('Start over', 'reset')}>Start over…</button>
  </section>
  <p class="footer-note"><a href="privacy.html">Privacy</a> · <a href="support.html">Support</a></p>

  <div class="nav-space"></div>
</main>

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
</style>
