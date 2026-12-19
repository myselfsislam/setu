<script lang="ts">
  import { appState, syncOn } from '$lib/store';
  import { parseBackup, hasData, describe, restore, download, canUndoRestore, undoRestore, RESTORED_FLAG } from '$lib/backup';
  import type { AppState } from '$lib/types';
  import SecHeader from './SecHeader.svelte';

  export let recovering = false;         // on the Recovery screen: the app's own data can't be used

  let canUndo = canUndoRestore(), undoing = false;
  let pending: AppState | null = null;   // backup waiting for confirmation
  let error = '';
  let note = '';
  let pasted = '';
  let fileInput: HTMLInputElement;

  $: since = $appState.lastBackup ? Math.floor((Date.now() - $appState.lastBackup) / 864e5) : null;
  $: deviceHasData = !recovering && hasData($appState);

  function doRestore() {
    if (!pending || !restore(pending, undefined, recovering)) { pending = null; error = 'Couldn’t save that on this device: storage is full or blocked. Nothing has changed.'; return; }
    try { sessionStorage.setItem(RESTORED_FLAG, '1'); } catch {}
    location.reload();
  }
  function doUndo() { undoRestore(); location.reload(); }

  function take(text: string) {
    error = ''; note = '';
    try { pending = parseBackup(text); }
    catch { pending = null; error = 'That isn’t a Setu backup, or it’s damaged. Choose the setu-backup-….json file you downloaded from Setu.'; }
  }

  function onFile(e: Event) {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => take(String(rd.result ?? ''));
    rd.onerror = () => { error = 'Couldn’t read that file. Try again, or paste the text below.'; };
    rd.readAsText(f);
    fileInput.value = '';
  }

  function doDownload() {
    if (download($appState)) {
      appState.patch(s => { s.lastBackup = Date.now(); });
      note = 'Backup file saved. Keep it somewhere safe, like email or cloud storage.';
    } else {
      note = 'Download isn’t available here. Copy the text under “Copy or paste as text” instead.';
    }
  }
</script>

<section class="card settings-section" id="backup" aria-label="Backup and restore">
  <SecHeader title="Backup and restore" d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3" />

  <p class="hint">{$syncOn ? '' : 'Your data is saved only on this device. '}A backup file lets you move it to a new phone or browser, or get it back if it’s cleared.</p>

  {#if pending}
    <div class="confirm" role="alertdialog" aria-labelledby="bk-q">
      <p id="bk-q" class="q">Restore this backup?</p>
      <p class="hint">{describe(pending)}.
        {#if recovering}It will replace the data Setu couldn’t open.{:else if deviceHasData}It will replace what’s on this device now (you can undo this for 7 days).{/if}</p>
      <div class="acts">
        <button class="btn btn-primary btn-sm" on:click={doRestore}>Restore</button>
        <button class="btn btn-ghost btn-sm" on:click={() => pending = null}>Cancel</button>
      </div>
    </div>
  {:else}
    <div class="acts">
      <label class="btn btn-primary btn-sm filebtn">
        Restore from file
        <input bind:this={fileInput} type="file" accept=".json,application/json" on:change={onFile} />
      </label>
      {#if deviceHasData}
      <button class="btn btn-ghost btn-sm" on:click={doDownload}>Download backup file</button>
      {/if}
    </div>
  {/if}

  {#if canUndo && !pending}
    <p class="hint">{undoing ? `Go back to your earlier data? Anything added here since then is removed${$syncOn ? ', and you may be signed out' : ''}.` : `${$syncOn ? 'Your account’s data replaced what was here' : 'You restored a backup'}. Your earlier data is kept for 7 days.`}</p>
    <div class="acts">
      <button class="btn btn-ghost btn-sm" on:click={() => (undoing ? doUndo() : (undoing = true))}>{undoing ? 'Yes, go back' : 'Undo restore'}</button>
      {#if undoing}<button class="btn btn-ghost btn-sm" on:click={() => (undoing = false)}>Keep this data</button>{/if}
    </div>
  {/if}

  {#if error}<p class="err" role="alert">{error}</p>{/if}
  {#if note}<p class="hint ok">{note}</p>{/if}
  {#if deviceHasData}
  <p class="hint">{since === null ? 'You haven’t made a backup yet.' : `Last backup: ${since === 0 ? 'today' : since + ' day' + (since > 1 ? 's' : '') + ' ago'}.`}</p>
  {/if}

  <details class="adv">
    <summary>Copy or paste as text</summary>
    {#if deviceHasData}
    <textarea readonly rows="3" aria-label="Your data as text" value={JSON.stringify($appState)}></textarea>
    {/if}
    <textarea rows="3" placeholder="Paste backup text here" aria-label="Paste backup text" bind:value={pasted}></textarea>
    <button class="btn btn-ghost btn-sm" disabled={!pasted.trim()} on:click={() => take(pasted)}>Restore from text</button>
  </details>
</section>

<style>
  .settings-section { padding: 16px 18px; margin-bottom: 12px; }
  .hint { font-size: 12.5px; color: var(--soft); line-height: 1.5; margin-bottom: 10px; }
  .hint.ok { color: var(--mint); font-weight: 500; }
  .acts { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
  .filebtn { position: relative; cursor: pointer; }
  .filebtn input { position: absolute; inset: 0; opacity: 0; width: 100%; cursor: pointer; }
  .filebtn:focus-within { outline: 2px solid var(--indigo); outline-offset: 2px; }
  .confirm { background: var(--t-indigo); border-radius: var(--r-sm); padding: 12px 14px; margin-bottom: 10px; }
  .q { font-weight: 700; font-size: 14px; margin-bottom: 4px; }
  .err { font-size: 13px; color: var(--rani); font-weight: 500; margin-bottom: 10px; }
  .adv summary { font-size: 13px; color: var(--indigo); font-weight: 600; cursor: pointer; }
  .adv textarea { width: 100%; margin: 10px 0 0; padding: 10px; font: inherit; font-size: 12px; border: 1.5px solid var(--rule);
                  border-radius: var(--r-sm); background: var(--bg); color: var(--ink); resize: vertical; }
  .adv .btn { margin-top: 8px; }
</style>
