<script lang="ts">
  // Shown instead of the app when the saved data can't be read. Nothing is written until the person chooses.
  import { deleteAll, saveFile, savedText } from '$lib/backup';
  import BackupCard from './BackupCard.svelte';
  const told = savedText();
  let asking = false, note = '';
  function copy() {
    note = saveFile('setu-saved-data.json', savedText(), 'application/json') ? 'Copy saved.' : 'Download isn’t available here.';
  }
</script>

<!-- Another tab may have repaired it -->
<svelte:window on:storage={e => e.key === 'setu-v1' && location.reload()} />

<main class="recovery" id="main" tabindex="-1">
  <section class="card">
    <h1>Setu couldn’t open your saved data</h1>
    <p>Nothing has been deleted. The data may be damaged, or saved by a newer version of Setu.</p>
    <p>Download a copy first. Then restore a backup, or start again.</p>
    {#if asking}
      <p role="alert"><b>Delete Setu’s data on this device? You can’t undo this. It also signs out of sync here; an online copy stays.</b></p>
      <button class="btn btn-primary btn-sm" on:click={() => deleteAll(told)}>Delete and start again</button>
      <button class="btn btn-ghost btn-sm" on:click={() => (asking = false)}>Cancel</button>
    {:else}
      <button class="btn btn-primary btn-sm" on:click={copy}>Download a copy</button>
      <button class="btn btn-ghost btn-sm" on:click={() => (asking = true)}>Start again</button>
    {/if}
    {#if note}<p role="status">{note}</p>{/if}
  </section>
  <BackupCard recovering />
</main>

<style>
  .recovery { max-width: 560px; width: 100%; margin: 0 auto; padding: 24px 12px; }
  .card { padding: 18px; margin-bottom: 12px; }
  h1 { font-size: 20px; }
  p { margin: 10px 0; line-height: 1.5; }
</style>
