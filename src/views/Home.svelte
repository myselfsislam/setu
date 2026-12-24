<script lang="ts">
  import { appState, fxRate, hideMoney, openSheet, syncStatus, viewMonth, dismissNudge } from '$lib/store';
  import { takeHome, isScot, ukTime } from '$lib/finance';
  import { balance, matchBank, monthKey, shiftKey, todayStats } from '$lib/daily';
  import { computeNudges } from '$lib/nudges';
  import { cats } from '$lib/categories';
  import { hasData } from '$lib/backup';
  import { today } from '$lib/clock';
  import { activeTab } from '$lib/store';
  import { gbp, gbp2, inrCompact, shortDate } from '$lib/format';
  import TodayCard from '../components/TodayCard.svelte';
  import Overview from '../components/Overview.svelte';
  import NudgeCard from '../components/NudgeCard.svelte';

  // Reactive: current month key
  $: current = monthKey($appState, $today);
  $: vm = $viewMonth ?? current;

  // Reactive: computed bank state
  $: P = $appState.profile;
  // Blank pension means 5%, as Settings says
  $: estPay = P?.salary ? takeHome(P.salary, P.pension === '' || P.pension == null ? 5 : Number(P.pension) || 0, isScot(P)).month : 0;
  $: B = balance($appState, vm, $fxRate, $today, estPay);
  $: budget = cats($appState).reduce((t, c) => t + (+c.budget || 0), 0);
  $: T = todayStats($appState, $today, budget);
  $: afterBills = B.bank - B.toPay;
  $: nextBill = B.toPayList[0];

  // In the last two weeks before pay day, the next month can start early
  $: payLinks = [P && (B.estimated ? 'Add the salary you got' : 'Change money in'), P && isCurrentMonth && T.daysLeft < 15 && 'Got paid early?'];

  const TOTAL = '= In your bank now';
  type Row = [label: string, amount: number, bill?: boolean];
  $: rows = ([
    [B.estimated ? 'Estimated salary' : 'Salary credited', B.salary],
    B.carry && ['+ Carried from last month', B.carry],
    B.other && ['+ Other money in', B.other],
    ...(B.bills.length ? B.bills.map(b => ['− ' + b.name, b.amtGBP, true]) : [['− Bills paid from UK money', 0]]),
    ['− Spending logged', B.spent],
    B.inv && ['− Investments logged', B.inv],
    B.adj && [(B.adj < 0 ? '−' : '+') + ' Adjustment', Math.abs(B.adj)],
    [TOTAL, B.bank],
  ] as (Row | 0)[]).filter((r): r is Row => !!r);
  $: metrics = ([['Bills paid', B.paid, 'bills'], ['Spent', B.spent, 'spent'], ['Invested', B.inv, 'invest'], ['Still to pay', B.toPay, 'due']] as [string, number, string][])
    .filter(m => m[2] !== 'invest' || m[1] > 0);

  // "Doesn't match your bank?"
  let actual = '';
  $: actualNum = actual.trim() === '' ? NaN : Number(actual.replace(/[£,\s]/g, '').replace('−', '-'));
  function saveActual() {
    if (!Number.isFinite(actualNum)) return;
    appState.update(s => matchBank(s, vm, B.bank, actualNum));
    actual = '';
  }
  const clearAdj = () => appState.update(s => matchBank(s, vm, 0, null));

  // Reactive: nudges (only show first undismissed)
  $: nudges = computeNudges($appState, B, $fxRate);
  $: activeNudge = nudges[0];

  // Reconciliation expand state
  let reconOpen = !!$appState.profile && window.matchMedia('(min-width: 1024px)').matches;   // open where there is room

  $: isCurrentMonth = vm === current;

  // Nothing saved on this device at all (fresh browser, new phone, or home-screen app with its own storage)
  $: isEmpty = !hasData($appState);

  const toSettings = () => activeTab.set('settings');
  function openRestore() {
    toSettings();
    setTimeout(() => document.getElementById('backup')?.scrollIntoView({ block: 'start' }), 50);
  }

  // Time since moving to the UK
  $: UT = ukTime($appState);
  $: sinceTxt = UT
    ? [UT.years ? `${UT.years} yr${UT.years > 1 ? 's' : ''}` : '', UT.months ? `${UT.months} mo` : '']
        .filter(Boolean).join(' ') || 'Less than a month'
    : '';
  const fmtDate = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

  // Balance sign
  $: balPos = B.bank >= 0;

  // Percentage bar segments
  $: total = Math.max(B.moneyIn, 1);
  $: segs = (() => {
    const pct = (v: number) => Math.min(100, (v / total) * 100);
    const bills = pct(B.paid), spent = pct(B.spent), inv = pct(B.inv), room = Math.max(0, 100 - bills - spent - inv), due = Math.min(room, pct(B.toPay));
    return [['bills', bills, 'Bills ' + gbp(B.paid)], ['spent', spent, 'Spending ' + gbp(B.spent)], ['invest', inv, 'Invested ' + gbp(B.inv)],
      ['due', due, 'Still to pay ' + gbp(B.toPay)], ['left', Math.max(0, room - due), 'Remaining']] as [string, number, string][];
  })();
</script>

<main class="home" id="main" tabindex="-1">


  <div class="col col-main">
  <!-- Hero card -->
  <div class="hero">
    <!-- "Not syncing…": this device may show other amounts than the rest -->
    {#if $syncStatus.text[0] === 'N'}<button class="pay" on:click={() => openSheet('account', 'Your account')}>{$syncStatus.text}</button>{/if}
    <div class="hero-label">In your bank now</div>

    <div class="hero-balance" class:neg={!balPos && !$hideMoney}>
      <span class="balance-gbp">{gbp(B.bank)}</span>
      <span class="balance-inr">≈ {inrCompact(B.bank * $fxRate)}</span>
    </div>

    <p class="hero-sub">
      {B.estimated ? 'Based on estimated salary' : 'Money in this month'} {gbp(B.moneyIn)}
    </p>
    {#each payLinks as label, n}{#if label}<button class="pay" on:click={() => openSheet('money', n ? label : 'Money in', { form: 'income', month: shiftKey(vm, n) })}>{label} ›</button>{/if}{/each}

    {#if B.toPay > 0 || isCurrentMonth}
    <div class="ahead">
      <button class="ahead-row" on:click={() => activeTab.set('bills')} data-testid="still-to-pay">
        <span>Still to pay{#if nextBill}<small>{B.toPayList.length} bill{B.toPayList.length === 1 ? '' : 's'} · {nextBill.due < $today ? 'overdue' : 'next'}: {nextBill.name}, {shortDate(nextBill.due)}</small>{:else}<small>No UK bills left this month</small>{/if}</span>
        <b>{gbp(B.toPay)} <i aria-hidden="true">›</i></b>
      </button>
      <div class="ahead-row">
        <span>After those bills</span><b data-testid="after-bills">{gbp(afterBills)}</b>
      </div>
      {#if isCurrentMonth}
      <div class="ahead-row">
        <span>Likely at month end<small>{T.paced ? 'If you keep spending at this pace' : 'If you spend the rest of your budget'}</small></span>
        <b data-testid="month-end">{gbp(afterBills - T.toCome)}</b>
      </div>
      {/if}
    </div>
    {/if}

    <!-- Progress bar -->
    <div class="progress" role="progressbar" aria-label="Month breakdown">
      {#each segs as [c, width, title]}<div class="progress-seg {c}" style="width:{width}%" {title}></div>{/each}
    </div>

    <!-- Metric row -->
    <div class="metrics">
      {#each metrics as [label, v, c]}
      <div class="metric">
        <span class="metric-dot {c}"></span>
        <div>
          <div class="metric-label">{label}</div>
          <div class="metric-val">{gbp(v)}</div>
          <div class="metric-inr">{inrCompact(v * $fxRate)}</div>
        </div>
      </div>
      {/each}
    </div>

    <!-- Reconciliation toggle -->
    <button class="recon-toggle" on:click={() => reconOpen = !reconOpen}>
      {isCurrentMonth ? 'Doesn’t match your bank?' : 'How is this worked out?'}
      <svg viewBox="0 0 24 24"
           style="transform: rotate({reconOpen ? 180 : 0}deg); transition: transform .2s">
        <path d="M6 9l6 6 6-6" />
      </svg>
    </button>
  </div>

  <!-- Reconciliation table (expandable) -->
  {#if reconOpen}
  <div class="recon-wrap">
    <table class="recon">
      <tbody>
        {#each rows as [label, v, isBill]}
        <tr class:total={label === TOTAL}>
          <th>{label}</th>
          <td class:dual={isBill}>{gbp(v)}{#if isBill}<span class="inr-sm">{inrCompact(v * $fxRate)}</span>{/if}</td>
        </tr>
        {/each}
      </tbody>
    </table>
    {#if isCurrentMonth}
    <form class="match" on:submit|preventDefault={saveActual}>
      <label for="actual-bal">What does your bank app say?</label>
      <div class="match-row">
        <span aria-hidden="true">£</span>
        <input id="actual-bal" type="text" inputmode="decimal" autocomplete="off" placeholder={gbp2(Math.max(0, B.bank)).slice(1)} bind:value={actual} />
        <button class="btn btn-primary btn-sm" disabled={!Number.isFinite(actualNum)}>Match</button>
      </div>
      <p class="match-note">Setu adds the difference as an adjustment for this month. Nothing else changes.
        {#if B.adj}<button type="button" class="match-clear" on:click={clearAdj}>Remove adjustment</button>{/if}</p>
    </form>
    {/if}
  </div>
  {/if}

  {#if isCurrentMonth && !isEmpty}
  <TodayCard {T} {budget} ownBudget={!!$appState.cats || !!P?.everyday} />
  {/if}
  <Overview card="spend" />
  </div>

  <div class="col col-side">
  <Overview card="bills" />
  <Overview card="wealth" />

  <!-- Time in the UK -->
  {#if UT}
  <section class="card uk-days" aria-label="Time in the UK">
    <div class="uk-main">
      <span class="uk-num">{UT.days.toLocaleString('en-GB')}</span>
      <span class="uk-unit">day{UT.days === 1 ? '' : 's'} since you moved to the UK</span>
    </div>
    <p class="uk-sub">
      {sinceTxt} · since {fmtDate(new Date(UT.moved + 'T00:00Z'))}
      {#if UT.away > 0}· {UT.away} day{UT.away === 1 ? '' : 's'} abroad, {UT.inUK.toLocaleString('en-GB')} in the UK{/if}
    </p>
    {#if UT.ilrApply}
    <p class="uk-sub">Earliest ILR application: {fmtDate(UT.ilrApply)}</p>
    {/if}
  </section>
  {:else if !isEmpty}
  <button class="card uk-days uk-empty" on:click={toSettings}>
    <span class="uk-unit">Add the date you moved to the UK to count your days here</span>
    <span class="uk-link">Settings →</span>
  </button>
  {/if}

  <!-- Nudge card — one at a time, dismissible -->
  {#if activeNudge && !$hideMoney}
  <div class="nudge-wrap">
    <NudgeCard nudge={activeNudge} onDismiss={dismissNudge} />
    {#if nudges.length > 1}
    <p class="nudge-more">{nudges.length - 1} more insight{nudges.length > 2 ? 's' : ''}</p>
    {/if}
  </div>
  {/if}

  <!-- Empty device: point existing users to sign-in or backup restore -->
  {#if isEmpty}
  <div class="restore card" role="note">
    <p class="setup-title">Already use Setu?</p>
    <p class="setup-sub">Your data isn't on this device yet. Restore your Setu backup file to bring everything back.</p>
    <p class="restore-warn">Have an account? Sign in and your data appears here.</p>
    <div class="restore-acts">
      <button class="btn btn-primary btn-sm" on:click={openRestore}>Restore a backup file</button>
      <button class="restore-sync" on:click={() => openSheet('account', 'Your account')}>Sign in instead →</button>
    </div>
  </div>
  {/if}

  <!-- No-setup prompt -->
  {#if !P?.salary}
  <div class="setup-prompt card">
    <div class="setup-icon">👋</div>
    <div>
      <p class="setup-title">Set up takes 3 minutes</p>
      <p class="setup-sub">Add your salary to see your real numbers.</p>
    </div>
    <button class="btn btn-primary btn-sm" on:click={toSettings}>Set up</button>
  </div>
  {/if}

  </div>

  <!-- Spacer for bottom nav -->
  <div class="nav-space"></div>
</main>

<style>
  .home {
    flex: 1;
    padding: 0 0 0;
    max-width: 560px;
    margin: 0 auto;
    width: 100%;
  }


  /* Hero */
  .hero {
    margin: 0 12px 12px;
    background: var(--hero-bg);
    border-radius: var(--r-xl);
    padding: 24px 22px 20px;
    color: var(--hero-ink);
  }

  .hero-label {
    font-size: 13px;
    font-weight: 500;
    color: var(--hero-soft);
    margin-bottom: 6px;
  }

  .hero-balance {
    display: flex;
    align-items: baseline;
    gap: 10px;
    margin-bottom: 6px;
    flex-wrap: wrap;
  }

  .hero-balance.neg .balance-gbp { color: #FCA5A5; }

  .balance-gbp {
    font-size: clamp(32px, 8vw, 44px);
    font-weight: 800;
    letter-spacing: -.03em;
    line-height: 1;
  }

  .balance-inr {
    font-size: 15px;
    font-weight: 500;
    color: var(--hero-soft);
  }

  .hero-sub {
    font-size: 13px;
    color: var(--hero-soft);
    margin-bottom: 18px;
  }

  .hero-sub:has(+ .pay) { margin-bottom: 0; }
  .pay { min-height: 44px; margin: 0 20px 8px 0; font-size: 14px; font-weight: 600; color: var(--hero-ink); text-decoration: underline; text-underline-offset: 3px; }
  .pay:focus-visible { outline: 2px solid var(--focus-on-hero); outline-offset: 2px; border-radius: var(--r-sm); }

  /* Still to pay, after bills, month end */
  .ahead { background: rgba(255,255,255,.1); border-radius: var(--r-md); padding: 2px 14px; margin-bottom: 18px; }
  .ahead-row {
    display: flex; justify-content: space-between; align-items: center; gap: 12px; width: 100%; min-height: 44px;
    padding: 8px 0; text-align: left; font-size: 14px; color: var(--hero-ink);
  }
  .ahead-row + .ahead-row { border-top: 1px solid rgba(255,255,255,.12); }
  .ahead-row small { display: block; font-size: 12px; color: var(--hero-soft-strong); }
  .ahead-row b { white-space: nowrap; font-weight: 700; }
  .ahead-row i { font-style: normal; }
  button.ahead-row:focus-visible { outline: 2px solid var(--focus-on-hero); outline-offset: 2px; border-radius: var(--r-sm); }

  /* Progress bar */
  .progress {
    display: flex;
    height: 6px;
    border-radius: 3px;
    overflow: hidden;
    background: rgba(255,255,255,.15);
    gap: 2px;
    margin-bottom: 18px;
  }

  .progress-seg { border-radius: 2px; transition: width .4s cubic-bezier(.4,0,.2,1); min-width: 2px; }
  .progress-seg.bills  { background: #F87171; }
  .progress-seg.spent  { background: #FBBF24; }
  .progress-seg.invest { background: #34D399; }
  .progress-seg.due    { background: #C4B5FD; }
  .progress-seg.left   { background: rgba(255,255,255,.35); }

  /* Metrics */
  .metrics {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(80px, 1fr));
    gap: 10px 0;
    padding-bottom: 18px;
    border-bottom: 1px solid rgba(255,255,255,.12);
    margin-bottom: 14px;
  }

  .metric {
    display: flex;
    gap: 8px;
    align-items: flex-start;
  }

  .metric-dot {
    width: 8px; height: 8px;
    border-radius: 50%;
    margin-top: 4px;
    flex-shrink: 0;
  }
  .metric-dot.bills  { background: #F87171; }
  .metric-dot.spent  { background: #FBBF24; }
  .metric-dot.invest { background: #34D399; }
  .metric-dot.due    { background: #C4B5FD; }

  .metric-label { font-size: 11px; color: var(--hero-soft); font-weight: 500; }
  .metric-val   { font-size: 15px; font-weight: 700; line-height: 1.2; }
  .metric-inr   { font-size: 11px; color: var(--hero-soft); }

  /* Recon toggle */
  .recon-toggle {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 500;
    color: var(--hero-soft);
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .recon-toggle svg { width: 16px; height: 16px; }
  .recon-toggle:hover { color: var(--hero-ink); }

  /* Reconciliation table */
  .recon-wrap {
    margin: 0 12px 12px;
    background: var(--card);
    border-radius: var(--r-lg);
    padding: 4px 0;
    box-shadow: var(--shadow-sm);
    animation: slide-in .18s ease;
  }

  @keyframes slide-in {
    from { opacity: 0; transform: translateY(-6px); }
    to   { opacity: 1; transform: translateY(0); }
  }

  .recon {
    width: 100%;
    border-collapse: collapse;
    font-size: 14px;
  }

  .recon th, .recon td {
    padding: 11px 18px;
    text-align: left;
    border-bottom: 1px solid var(--rule);
  }

  .recon tr:last-child th,
  .recon tr:last-child td { border-bottom: none; }

  .recon th { font-weight: 400; color: var(--soft); }
  .recon td { text-align: right; font-weight: 600; }

  .recon tr.total th,
  .recon tr.total td { font-weight: 700; color: var(--ink); font-size: 15px; }

  /* Match your bank */
  .match { padding: 14px 18px; border-top: 1px solid var(--rule); font-size: 14px; }
  .match label { display: block; font-weight: 600; margin-bottom: 8px; }
  .match-row { display: flex; align-items: center; gap: 8px; }
  .match-row input {
    flex: 1; min-width: 0; padding: 9px 12px; font: inherit; font-size: 16px; color: var(--ink); background: var(--bg);
    border: 1.5px solid var(--field-border); border-radius: var(--r-sm);
  }
  .match-note { font-size: 12.5px; color: var(--text-2); margin-top: 8px; }
  .match-clear { color: var(--accent-ink); font-weight: 600; text-decoration: underline; }

  .dual { display: flex; flex-direction: column; align-items: flex-end; gap: 1px; }
  .inr-sm { font-size: 11px; color: var(--soft); font-weight: 400; }

  /* Time in the UK */
  .uk-days { display: block; margin: 0 12px 12px; padding: 14px 18px; text-align: left; width: calc(100% - 24px); }
  .uk-main { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
  .uk-num  { font-size: 26px; font-weight: 800; letter-spacing: -.02em; color: var(--indigo); line-height: 1.1; }
  .uk-unit { font-size: 14px; font-weight: 600; color: var(--ink); }
  .uk-sub  { font-size: 12.5px; color: var(--soft); margin-top: 4px; }
  .uk-empty { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .uk-link { font-size: 13px; font-weight: 600; color: var(--indigo); white-space: nowrap; }

  /* Nudge */
  .nudge-wrap { padding: 0 12px; margin-bottom: 10px; }
  .nudge-more {
    text-align: center; font-size: 12px; color: var(--faint);
    padding: 6px 0 2px; font-weight: 500;
  }

  /* Restore prompt */
  .restore { margin: 4px 12px 12px; padding: 16px 18px; border: 1.5px solid var(--indigo); }
  .restore .setup-sub { margin-bottom: 8px; }
  .restore-acts { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
  .restore-sync { font-size: 13px; font-weight: 600; color: var(--indigo); text-decoration: none; min-height: 44px; }
  .restore-warn { font-size: 12.5px; color: var(--rani); font-weight: 500; margin-bottom: 12px; }

  /* Setup prompt */
  .setup-prompt {
    display: flex;
    align-items: center;
    gap: 14px;
    margin: 4px 12px 12px;
    padding: 16px 18px;
  }
  .setup-icon { font-size: 28px; flex-shrink: 0; }
  .setup-title { font-weight: 700; font-size: 15px; margin-bottom: 2px; }
  .setup-sub   { font-size: 13px; color: var(--soft); }
  .setup-prompt .btn { flex-shrink: 0; margin-left: auto; white-space: nowrap; }
</style>
