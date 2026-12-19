<script lang="ts">
  import { derived } from 'svelte/store';
  import { appState, fxRate, viewMonth, dismissNudge } from '$lib/store';
  import { mKey, addMonths, bankParts, computeNudges, ukTime } from '$lib/finance';
  import { activeTab } from '$lib/store';
  import { gbp, inrCompact, mLabel } from '$lib/format';
  import NudgeCard from '../components/NudgeCard.svelte';

  // Reactive: current month key
  $: vm = $viewMonth ?? mKey($appState);

  // Reactive: computed bank state
  $: B = bankParts($appState, vm, $fxRate);

  // Reactive: nudges (only show first undismissed)
  $: allNudges = computeNudges($appState, vm, $fxRate);
  $: dismissed = new Set($appState.dismissedNudges ?? []);
  $: nudges = allNudges.filter(n => !dismissed.has(n.id));
  $: activeNudge = nudges[0] ?? null;

  // Reconciliation expand state
  let reconOpen = false;

  // Month navigation
  function prevMonth() { viewMonth.set(addMonths(vm, -1)); }
  function nextMonth() {
    const next = addMonths(vm, 1);
    const current = mKey($appState);
    if (next <= current) viewMonth.set(next === current ? null : next);
  }

  $: isCurrentMonth = vm === mKey($appState);

  // Nothing saved on this device at all (fresh browser, new phone, or home-screen app with its own storage)
  $: isEmpty = !$appState.profile && !($appState.items?.length) && !($appState.holdings?.length);

  function openRestore() {
    activeTab.set('settings');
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
  $: billsPct  = Math.min(100, (B.paid  / total) * 100);
  $: spentPct  = Math.min(100, (B.spent / total) * 100);
  $: invPct    = Math.min(100, (B.inv   / total) * 100);
  $: leftPct   = Math.max(0, 100 - billsPct - spentPct - invPct);
</script>

<main class="home">

  <!-- Month navigation bar -->
  <div class="month-bar">
    <button class="month-btn" on:click={prevMonth} aria-label="Previous month">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"
           stroke-linecap="round" stroke-linejoin="round">
        <path d="M15 18l-6-6 6-6" />
      </svg>
    </button>
    <span class="month-label">{mLabel(vm)}</span>
    <button class="month-btn" on:click={nextMonth} aria-label="Next month"
            disabled={isCurrentMonth}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"
           stroke-linecap="round" stroke-linejoin="round">
        <path d="M9 18l6-6-6-6" />
      </svg>
    </button>
  </div>

  <!-- Hero card -->
  <div class="hero">
    <div class="hero-label">In your bank now</div>

    <div class="hero-balance" class:neg={!balPos}>
      <span class="balance-gbp">{gbp(B.bank)}</span>
      <span class="balance-inr">≈ {inrCompact(B.bank * $fxRate)}</span>
    </div>

    <p class="hero-sub">
      {B.estimated ? 'Based on estimated salary' : 'Money in this month'} {gbp(B.moneyIn)}
    </p>

    <!-- Progress bar -->
    <div class="progress" role="progressbar" aria-label="Month breakdown">
      <div class="progress-seg bills"  style="width:{billsPct}%"  title="Bills {gbp(B.paid)}"></div>
      <div class="progress-seg spent"  style="width:{spentPct}%"  title="Spending {gbp(B.spent)}"></div>
      <div class="progress-seg invest" style="width:{invPct}%"    title="Invested {gbp(B.inv)}"></div>
      <div class="progress-seg left"   style="width:{leftPct}%"   title="Remaining"></div>
    </div>

    <!-- Metric row -->
    <div class="metrics">
      <div class="metric">
        <span class="metric-dot bills"></span>
        <div>
          <div class="metric-label">Bills paid</div>
          <div class="metric-val">{gbp(B.paid)}</div>
          <div class="metric-inr">{inrCompact(B.paid * $fxRate)}</div>
        </div>
      </div>
      <div class="metric">
        <span class="metric-dot spent"></span>
        <div>
          <div class="metric-label">Spent</div>
          <div class="metric-val">{gbp(B.spent)}</div>
          <div class="metric-inr">{inrCompact(B.spent * $fxRate)}</div>
        </div>
      </div>
      {#if B.inv > 0}
      <div class="metric">
        <span class="metric-dot invest"></span>
        <div>
          <div class="metric-label">Invested</div>
          <div class="metric-val">{gbp(B.inv)}</div>
          <div class="metric-inr">{inrCompact(B.inv * $fxRate)}</div>
        </div>
      </div>
      {/if}
      <div class="metric">
        <span class="metric-dot left"></span>
        <div>
          <div class="metric-label">In bank</div>
          <div class="metric-val">{gbp(B.bank)}</div>
          <div class="metric-inr">{inrCompact(B.bank * $fxRate)}</div>
        </div>
      </div>
    </div>

    <!-- Reconciliation toggle -->
    <button class="recon-toggle" on:click={() => reconOpen = !reconOpen}>
      How is this worked out?
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
           stroke-linecap="round" stroke-linejoin="round"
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
        <tr>
          <th>{B.estimated ? 'Estimated salary' : 'Salary credited'}</th>
          <td>{gbp(B.sal)}</td>
        </tr>
        {#if B.carry}
        <tr>
          <th>+ Carried from last month</th>
          <td>{gbp(B.carry)}</td>
        </tr>
        {/if}
        {#each B.paidList as line}
        <tr>
          <th>− {line.c.name}</th>
          <td class="dual">
            <span>{gbp(line.amt)}</span>
            <span class="inr-sm">{inrCompact(line.amt * $fxRate)}</span>
          </td>
        </tr>
        {/each}
        {#if B.paidList.length === 0}
        <tr>
          <th>− Bills paid from UK money</th>
          <td>{gbp(0)}</td>
        </tr>
        {/if}
        <tr>
          <th>− Spending logged</th>
          <td>{gbp(B.spent)}</td>
        </tr>
        {#if B.inv}
        <tr>
          <th>− Investments logged</th>
          <td>{gbp(B.inv)}</td>
        </tr>
        {/if}
        {#if B.adj}
        <tr>
          <th>{B.adj < 0 ? '−' : '+'} Adjustment</th>
          <td>{gbp(Math.abs(B.adj))}</td>
        </tr>
        {/if}
        <tr class="total">
          <th>= In your bank now</th>
          <td>{gbp(B.bank)}</td>
        </tr>
      </tbody>
    </table>
  </div>
  {/if}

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
  <button class="card uk-days uk-empty" on:click={() => activeTab.set('settings')}>
    <span class="uk-unit">Add the date you moved to the UK to count your days here</span>
    <span class="uk-link">Settings →</span>
  </button>
  {/if}

  <!-- Nudge card — one at a time, dismissible -->
  {#if activeNudge}
  <div class="nudge-wrap">
    <NudgeCard nudge={activeNudge} on:dismiss={e => dismissNudge(e.detail)} />
    {#if nudges.length > 1}
    <p class="nudge-more">{nudges.length - 1} more insight{nudges.length > 2 ? 's' : ''}</p>
    {/if}
  </div>
  {/if}

  <!-- Empty device: point existing users to sync / backup restore in the full app -->
  {#if isEmpty}
  <div class="restore card" role="note">
    <p class="setup-title">Already use Setu?</p>
    <p class="setup-sub">Your data isn't on this device yet. Restore your Setu backup file to bring everything back.</p>
    <p class="restore-warn">Don't add anything here first, or it could mix with your synced data.</p>
    <div class="restore-acts">
      <button class="btn btn-primary btn-sm" on:click={openRestore}>Restore a backup file</button>
      <a href="/setu/legacy.html" class="restore-sync" target="_self">I use sync instead →</a>
    </div>
  </div>
  {/if}

  <!-- No-setup prompt -->
  {#if !$appState.profile?.salary}
  <div class="setup-prompt card">
    <div class="setup-icon">👋</div>
    <div>
      <p class="setup-title">Set up takes 3 minutes</p>
      <p class="setup-sub">Add your salary to see your real numbers.</p>
    </div>
    <button class="btn btn-primary btn-sm" on:click={() => activeTab.set('settings')}>Set up</button>
  </div>
  {/if}

  <!-- Spacer for bottom nav -->
  <div style="height: calc(var(--nav-h) + var(--safe-b) + 16px)"></div>
</main>

<style>
  .home {
    flex: 1;
    padding: 0 0 0;
    max-width: 560px;
    margin: 0 auto;
    width: 100%;
  }

  /* Month bar */
  .month-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 16px 8px;
    gap: 8px;
  }

  .month-label {
    font-size: 14px;
    font-weight: 600;
    color: var(--soft);
    letter-spacing: .02em;
  }

  .month-btn {
    width: 32px; height: 32px;
    border-radius: 50%;
    display: grid; place-items: center;
    color: var(--soft);
    transition: background .12s;
  }
  .month-btn:hover { background: var(--rule); }
  .month-btn:disabled { opacity: .3; pointer-events: none; }
  .month-btn svg { width: 18px; height: 18px; }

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
  .metric-dot.left   { background: rgba(255,255,255,.5); }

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
  .restore-sync { font-size: 13px; font-weight: 600; color: var(--indigo); text-decoration: none; }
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
