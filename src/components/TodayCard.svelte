<script lang="ts">
  import { activeTab } from '$lib/store';
  import { gbp, gbp2, shortDate } from '$lib/format';
  import type { Today } from '$lib/daily';
  import QuickAdd from './QuickAdd.svelte';
  import LazySheetHost from './LazySheetHost.svelte';

  export let T: Today;
  export let budget: number;
  export let ownBudget: boolean;   // false = still on the £600 starter budget

  let adding = false;
  $: over = T.left < 0;
  $: pct = Math.min(100, (T.spent / T.allow) * 100) || 0;   // nothing allowed: full once anything is spent
  $: top = Math.max(1, T.perDay, ...T.week.map(d => d.spent));
  // Days from last month stay visible in grey, but never count towards this month.
  $: weekTotal = T.week.slice(T.old).reduce((t, d) => t + d.spent, 0);
</script>

<section class="card today" aria-labelledby="today-h">
  <div class="head">
    <h2 id="today-h">Today</h2>
    <button class="btn btn-tonal btn-sm" on:click={() => (adding = true)}>+ Add spending</button>
  </div>

  <div class="quick-row"><QuickAdd /></div>

  {#if budget > 0}
  <p class="big" class:over data-testid="today-left">
    {#if T.monthLeft < 0}<b>{gbp(-T.monthLeft)}</b> over this month’s budget
    {:else if over}<b>{gbp2(-T.left)}</b> over for today
    {:else}<b>{gbp2(T.left)}</b> left for today{/if}
  </p>
  <div class="bar" class:over aria-hidden="true"><i style="width:{pct}%"></i></div>
  <p class="sub">
    <span data-testid="today-spent">{gbp2(T.spent)} spent today</span>{#if T.monthLeft >= 0}. {gbp(T.monthLeft)} left for {T.daysLeft === 1 ? 'the last day' : `${T.daysLeft} days`}{/if}.
    {#if !ownBudget}This uses a starter budget of {gbp(budget)} a month. <button class="lnk" on:click={() => activeTab.set('settings')}>Set your own</button>{/if}
  </p>
  {:else}
  <p class="big" data-testid="today-left"><b>{gbp2(T.spent)}</b> spent today</p>
  <p class="sub"><button class="lnk" on:click={() => activeTab.set('settings')}>Set a budget</button> to see what you can spend each day.</p>
  {/if}

  <div class="week-head"><span>Last 7 days{T.old ? ' (grey: last month)' : ''}</span><button class="lnk" on:click={() => activeTab.set('spend')}>{gbp(weekTotal)} spent{T.old ? ' this month' : ''}</button></div>
  <ol class="week">
    {#each T.week as d, i (d.day)}
    {@const label = `${shortDate(d.day)}: ${gbp2(d.spent)}${i < T.old ? ', last month' : ''}`}
    <li class:now={i === 6} class:old={i < T.old} class:hi={budget > 0 && d.spent > T.perDay}>
      <span class="vh">{label}</span>
      <span class="col" aria-hidden="true" title={label}><i style="height:{(d.spent / top) * 100}%"></i></span>
      <span class="day" aria-hidden="true">{'SMTWTFS'[new Date(d.day).getUTCDay()]}</span>
    </li>
    {/each}
    <li class="line" aria-hidden="true" hidden={budget <= 0} style="--y:{T.perDay / top};grid-column:{T.old + 1} / -1"></li>
  </ol>
  {#if budget > 0}<p class="key">Dashed line: your budget spread evenly, {gbp(T.perDay)} a day</p>{/if}
</section>

{#if adding}<LazySheetHost kind="spend" title="Log spending" onClose={() => (adding = false)} />{/if}

<style>
  .quick-row { margin: 10px 0 14px; }
  .today { margin: 0 12px 12px; padding: 16px 18px; }
  .head, .week-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  h2 { font-size: 15px; font-weight: 700; }
  .big { font-size: 15px; color: var(--ink); margin: 8px 0 10px; }
  .big b { font-size: 28px; font-weight: 800; letter-spacing: -.02em; line-height: 1.1; margin-right: 2px; }
  .big.over b { color: var(--neg-ink); }
  .bar { height: 6px; border-radius: 3px; background: var(--meter-track); overflow: hidden; }
  .bar i { display: block; height: 100%; border-radius: 3px; background: var(--meter-sns); transition: width var(--dur-3) var(--ease-std); }
  .bar.over i { background: var(--meter-over); }
  .sub { font-size: 13px; color: var(--text-2); margin-top: 8px; }
  .lnk { color: var(--accent-ink); font-weight: 600; font-size: inherit; text-decoration: underline; text-underline-offset: 2px; }
  .week-head { font-size: 13px; font-weight: 600; margin-top: 16px; }
  .week { position: relative; list-style: none; display: grid; grid-template-columns: repeat(7, 1fr); gap: 8px; margin-top: 10px; }
  /* Centred here, not by margins on the bar: wide.css clears the margins of everything in a .col */
  .col { display: flex; align-items: flex-end; justify-content: center; height: 56px; border-bottom: 1px solid var(--rule); }
  .col i { width: 100%; max-width: 32px; margin: 0 auto; border-radius: 4px 4px 0 0; background: var(--meter-cash); }
  .now .col i { background: var(--meter-sns); }
  .hi .col i { background: var(--meter-over); }
  .old .col i { background: var(--field-border); }
  /* The new month starts here */
  .week li { position: relative; }
  .week .line { position: absolute; }
  .old + :not(.old, .line)::before { content: ''; position: absolute; left: -5px; top: 0; bottom: 0; border-left: 1.5px solid var(--text-2); }
  .day { display: block; text-align: center; font-size: 11px; color: var(--text-2); margin-top: 4px; }
  .now .day { color: var(--ink); font-weight: 700; }
  .line { position: absolute; left: 0; right: 0; top: calc(56px * (1 - var(--y))); border-top: 1.5px dashed var(--text-2); pointer-events: none; }
  .key { font-size: 12px; color: var(--text-2); margin-top: 6px; }
</style>
