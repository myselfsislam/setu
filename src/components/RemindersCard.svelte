<script lang="ts">
  import { appState } from '$lib/store';
  import { saveFile } from '$lib/backup';
  import { today } from '$lib/clock';
  import { billReminders, buildIcs } from '$lib/reminders';

  let bills = true, payday = true, daily = false, time = '20:00', lead: 0 | 1 | 3 = 1, note = '';
  $: n = billReminders($appState, $today).length;
  $: none = !(bills && n) && !payday && !(daily && time);

  function save() {
    const ics = buildIcs($appState, { bills, payday, daily: daily && time ? time : null, lead }, new Date());
    note = saveFile('setu-reminders.ics', ics, 'text/calendar;charset=utf-8')
      ? 'File saved. Open it to add the reminders to your calendar.' : 'Couldn’t save the file in this browser.';
  }
</script>

<section class="card rem" aria-labelledby="rem-h">
  <h2 id="rem-h">Get reminders</h2>
  <p class="soft2">Setu makes a calendar file, and your phone or computer’s calendar does the reminding.</p>

  <label class="opt"><input type="checkbox" bind:checked={bills} disabled={!n} /> <span>Bills{n ? ` (${n})` : ': none set up yet'}</span></label>
  {#if bills && n}
  <label class="sub">Remind me
    <select bind:value={lead}><option value={0}>on the day</option><option value={1}>the day before</option><option value={3}>3 days before</option></select></label>
  {/if}
  <label class="opt"><input type="checkbox" bind:checked={payday} /> <span>Pay day</span></label>
  <label class="opt"><input type="checkbox" bind:checked={daily} /> <span>Log my spending, every day</span></label>
  {#if daily}<label class="sub">At <input type="time" bind:value={time} required /></label>{/if}

  <button class="btn btn-tonal btn-sm" disabled={none} on:click={save}>Save calendar file</button>
  {#if note}<p class="soft2" role="status">{note}</p>{/if}
  <p class="soft2">Bill names go into your calendar, which may sync online. Amounts are left out. If your bills change, remove the old reminders and save a new file. Some calendars use their own alert times.</p>
</section>

<style>
  .rem { margin: 8px 12px 12px; padding: 16px 18px; }
  h2 { font-size: 15px; font-weight: 700; margin-bottom: 4px; }
  .soft2 { font-size: 13px; color: var(--text-2); }
  .opt { display: flex; align-items: center; gap: 10px; min-height: 40px; font-size: 15px; }
  .opt input { width: 20px; height: 20px; accent-color: var(--indigo); flex-shrink: 0; }
  .sub { display: flex; align-items: center; gap: 8px; font-size: 14px; color: var(--text-2); padding: 0 0 8px 30px; }
  .sub select, .sub input {
    font: inherit; font-size: 16px; color: var(--ink); background: var(--bg); padding: 7px 10px;
    border: 1.5px solid var(--field-border); border-radius: var(--r-sm);
  }
  .btn { margin: 8px 0 10px; }
</style>
