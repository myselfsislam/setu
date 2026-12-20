<script lang="ts">
  // LAZY chunk (ADR-006). Sign in, create an account, move an old one over, change the password, sign out.
  import { appState, syncStatus } from '$lib/store';
  import { hasData } from '$lib/backup';
  import { longDate } from '$lib/format';
  import { isoDay } from '$lib/daily';
  import * as acc from '$lib/sync/engine';
  import { isEmpty } from '$lib/sync/merge';
  import type { SheetPayload, SheetResult } from '$lib/types';

  let { payload, onClose }: { payload: SheetPayload; onClose: (r?: SheetResult) => void } = $props();
  type Step = 'in' | 'up' | 'old' | 'confirm' | 'reset' | 'locked' | 'choose' | 'account' | 'update' | 'change' | 'delete';
  // svelte-ignore state_referenced_locally
  const q = new URLSearchParams(payload.link ?? ''), link = q.get('access_token') && q.get('type') === 'recovery'
    ? { access_token: q.get('access_token')!, refresh_token: q.get('refresh_token') ?? '', expires_in: +(q.get('expires_in') ?? 3600) } : null;
  let s = $state.raw(acc.session());
  const home = (): Step => (s?.key ? 'account' : 'in');
  let step = $state<Step>(link ? 'reset' : q.size ? 'in' : home());
  let email = $state(acc.session()?.email ?? ''), pw = $state(''), pw2 = $state(''), old = $state(''), phrase = $state(''), askPhrase = $state(false), show = $state(false);
  let busy = $state(''), err = $state(''), note = $state('');
  let ready = $state.raw<acc.Ready | null>(null), locked = $state.raw<acc.Locked | null>(null), choice = $state<acc.Choice | ''>('');
  // svelte-ignore state_referenced_locally
  if (q.size && !link) note = q.get('access_token') ? 'Email confirmed. Now sign in with your password.' : '';
  // svelte-ignore state_referenced_locally
  if (q.get('error_description')) err = 'That link didn’t work. It may have expired. Ask for a new one.';
  // svelte-ignore state_referenced_locally
  if (link) acc.linkEmail(link).then(e => (email = e), () => { err = 'That link has expired. Ask for a new one.'; step = 'in'; });

  const MIN = 10;
  function why(e: unknown): string {
    const m = String((e as Error)?.message ?? ''), c = e instanceof acc.Stop ? e.code : /quota/i.test(String((e as Error)?.name)) ? 'storage' : '';
    return c === 'wrong' ? 'That password isn’t right.' : c === 'storage' ? 'Couldn’t save: storage on this device is full or blocked.'
      : c === 'again' ? 'Please sign in again.' : c === 'gone' ? 'There’s no online copy any more. Sign out, then sign in again to make a new one.'
      : c === 'moved' ? 'This account is already updated. Go back and sign in with this password.' : c === 'reused' ? 'Choose a password you haven’t used for this account.'
      : c === 'locked' ? 'Couldn’t unlock your online copy.'
      : /invalid login/i.test(m) ? 'That email and password don’t match.' + (step === 'in' ? ' If your account is from before 20 December 2026 and you haven’t updated it yet, use the link below.' : step === 'old' ? ' If you’ve already updated this account, go back and sign in with the new password.' : '') : /already.*registered/i.test(m) ? 'There’s already an account with this email. Sign in instead.'
      : /not confirmed/i.test(m) ? 'Confirm your email first: open the email we sent and tap the link.' : /rate|too many|security purposes/i.test(m) ? 'Too many tries. Wait a few minutes, then try again.'
      : /reauthent/i.test(m) ? 'For safety, sign out, sign in again, then retry.'
      : navigator.onLine ? 'Couldn’t reach the sync service. Your data on this device is safe. Try again in a minute' + (['reset', 'update', 'change', 'old'].includes(step) ? ', with the same passwords.' : '.') : 'You’re offline. Connect, then try again.';
  }
  async function run(label: string, fn: () => Promise<void>) {
    if (busy) return;
    busy = label; err = note = '';
    try { await fn(); } catch (e) { err = why(e); if (e instanceof acc.Stop && e.code === 'locked' && step === 'old') { askPhrase = true; err = 'Your online copy is locked with an earlier sync passphrase. Enter it below.'; } }
    finally { busy = ''; }
  }
  const go = (x: Step) => { step = x; err = note = pw = pw2 = old = ''; };
  function bad(fresh: boolean): boolean {
    err = !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) ? 'Enter a valid email address.' : !pw ? 'Enter your password.'
      : fresh && pw.length < MIN ? `Use at least ${MIN} characters.` : fresh && pw !== pw2 ? 'The two passwords don’t match.' : fresh && old && pw === old ? 'Choose a new password, different from the old one.' : '';
    return !!err;
  }
  async function next(r: acc.SignedIn | null) {
    if (!r) { step = 'confirm'; return; }
    if ('locked' in r) { locked = r.locked; old = ''; step = 'locked'; return; }
    await done(r.ready);
  }
  async function done(r: acc.Ready) {
    if (acc.mustChoose(r)) { ready = r; choice = ''; step = 'choose'; return; }
    if (!await acc.finish(r)) onClose({ message: 'Signed in. Your data stays in sync.' });
  }
  function submit(e: Event) {
    e.preventDefault(); err = '';
    if (step === 'in') { if (!bad(false)) run('Signing in…', async () => next(await acc.signIn(email, pw))); }
    else if (step === 'up') { if (!bad(true)) run('Creating your account…', async () => next(await acc.signUp(email, pw))); }
    else if (step === 'old') { if (!old) err = 'Enter your old password.'; else if (!bad(true)) run('Updating your account…', async () => done(await acc.moveOver(email, old, pw, phrase))); }
    else if (step === 'reset') { if (!bad(true)) run('Saving…', async () => next(await acc.resetPassword(link!, pw))); }
    else if (step === 'update') { if (!bad(true)) run('Updating your account…', async () => { await acc.moveOverHere(pw); onClose({ message: 'Account updated. Use the new password on your other devices.' }); }); }
    else if (step === 'change') { if (!old) err = 'Enter your current password.'; else if (!bad(true)) run('Changing your password…', async () => { await acc.changePassword(old, pw); onClose({ message: 'Password changed. Sign in again on your other devices.' }); }); }
    else if (step === 'locked') { if (!old) err = 'Enter the earlier password.'; else run('Unlocking…', async () => done(await acc.unlock(locked!, old))); }
    else if (step === 'choose') { if (!choice) err = 'Choose one.'; else run('Saving…', async () => { if (!await acc.finish(ready!, choice as acc.Choice)) onClose({ message: 'Signed in. Your data stays in sync.' }); }); }
  }
  const forgot = () => { if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) { err = 'Enter your email above first.'; return; }
    run('Sending…', async () => { await acc.forgot(email); note = 'If there’s an account with this email, we’ve sent a link to choose a new password. Open it on this device.'; }); };
  const size = (o: { items?: unknown; holdings?: unknown } | null | undefined) => `${(o?.items as unknown[])?.length ?? 0} spending entries, ${(o?.holdings as unknown[])?.length ?? 0} investments`;
  const st = $derived($syncStatus);
  async function again() { await acc.syncNow(); s = acc.session(); }
</script>

{#snippet emailField(fixed = false)}
  <label class="f"><span>Email</span><input type="email" inputmode="email" autocomplete="username" bind:value={email} readonly={fixed} /></label>
{/snippet}
{#snippet secret(label: string, get: () => string, set: (v: string) => void, ac: 'current-password' | 'new-password' | 'off')}
  <label class="f"><span>{label}</span><input type={show ? 'text' : 'password'} autocomplete={ac} autocapitalize="none" spellcheck="false" value={get()} oninput={e => set(e.currentTarget.value)} /></label>
{/snippet}
{#snippet newPw(label = 'Password')}
  {@render secret(`${label} (at least ${MIN} characters)`, () => pw, v => (pw = v), 'new-password')}
  {@render secret('Type it again', () => pw2, v => (pw2 = v), 'new-password')}
{/snippet}
{#snippet showPw()}<label class="chk"><input type="checkbox" bind:checked={show} /> Show password</label>{/snippet}
{#snippet acts(label: string, back?: () => void)}
  {#if err}<p class="err" role="alert">{err}</p>{/if}
  <p class="hint" role="status">{busy || note}</p>
  <div class="sheet-actions">
    <button type="button" class="btn btn-ghost btn-sm" disabled={!!busy} onclick={back ?? (() => onClose())}>{back ? 'Back' : 'Cancel'}</button>
    <button type="submit" class="btn btn-primary" disabled={!!busy}>{label}</button>
  </div>
{/snippet}

<form class="acc" onsubmit={submit} novalidate>
{#if step === 'in' || step === 'up'}
  <div class="seg" role="group" aria-label="Sign in or create an account">
    <button type="button" aria-pressed={step === 'in'} onclick={() => go('in')}>Sign in</button>
    <button type="button" aria-pressed={step === 'up'} onclick={() => go('up')}>Create account</button>
  </div>
  {#if step === 'up'}<p class="hint">See the same data on your phone and computer. It’s encrypted on this device first, and your password is never sent, so only you can read it.</p>{/if}
  {@render emailField()}
  {#if step === 'up'}{@render newPw()}<p class="warn">We can’t reset this for you without losing the online copy. Pick a password you’ll remember, or save it in a password manager.</p>
  {:else}{@render secret('Password', () => pw, v => (pw = v), 'current-password')}{/if}
  {@render showPw()}
  {@render acts(step === 'up' ? 'Create account' : 'Sign in')}
  {#if step === 'in'}
  <div class="links"><button type="button" onclick={forgot}>Forgot your password?</button>
    <button type="button" onclick={() => go('old')}>My account is from before 20 December 2026</button></div>
  {/if}

{:else if step === 'old'}
  <p class="hint">Only for an account you haven’t updated yet. Enter the password you’ve used so far, then choose a new one. Your old password is sent once more, to find your account. The new one never leaves your device.</p>
  {@render emailField()}
  {@render secret('Old password', () => old, v => (old = v), 'current-password')}
  {#if askPhrase}{@render secret('Earlier sync passphrase', () => phrase, v => (phrase = v), 'off')}{/if}
  {@render newPw('New password')}
  {@render showPw()}
  {@render acts('Update and sign in', () => go('in'))}

{:else if step === 'confirm'}
  <p>We’ve sent an email to <b>{email}</b>. Open it, tap the link, then sign in here with your password.</p>
  <p class="hint">Can’t see it? Check your spam folder. If you already have an account with this email, sign in instead.</p>
  <div class="sheet-actions"><button type="button" class="btn btn-primary" onclick={() => go('in')}>Sign in</button></div>

{:else if step === 'reset'}
  <p>Choose a new password{email ? ' for ' : ''}<b>{email}</b>.</p>
  {#if s && email && s.email !== email}<p class="warn">This link is for a different account. You’re signed in as <b>{s.email}</b> here, and continuing signs that account out. If you didn’t ask for this email, close this.</p>{/if}
  {@render newPw('New password')}
  {@render showPw()}
  {@render acts('Save new password')}

{:else if step === 'locked'}
  <p>Your online copy is locked with an earlier password, so this one can’t open it.</p>
  {@render secret('Earlier password', () => old, v => (old = v), 'off')}
  {@render showPw()}
  {@render acts('Unlock')}
  {#if hasData($appState)}
  <div class="links"><p class="hint">Can’t remember it? You can replace the online copy with this device’s data ({size($appState)}). Anything that’s only online will be lost.</p>
    <button type="button" disabled={!!busy} onclick={() => run('Replacing…', async () => done(await acc.replaceLocked(locked!)))}>Replace the online copy</button></div>
  {:else}<p class="hint">Can’t remember it? Open Setu on a device that still has your data, and use “Forgot your password?” there.</p>{/if}

{:else if step === 'choose'}
  <p>Your account and this device have different data. What should Setu keep?</p>
  {#each [['online', 'Use my online data', `${size(ready!.remote)}, saved ${longDate(isoDay(new Date(ready!.row?.updated_at ?? Date.now())))}. This device’s data is kept for 7 days in case you change your mind.`],
    ['both', 'Put both together', 'Keeps every entry from both. Where they differ, the online version is used.'],
    ['device', 'Use this device’s data', `${size($appState)}. Replaces the online copy, and the data on your other signed-in devices. You can’t undo this.`]] as [k, t, sub]}
  <label class="opt"><input type="radio" name="choice" value={k} bind:group={choice} /><span>{t}<small>{sub}</small></span></label>
  {/each}
  {@render acts('Continue')}

{:else if step === 'account' && s}
  <div><small>Signed in as</small><b class="em">{s.email}</b><p class="hint" role="status">{busy || st.text}</p></div>
  {#if err}<p class="err" role="alert">{err}</p>{/if}
  {#if !s.v}<div class="warn"><b>Update your account</b><br />Choose a new password that never leaves your device. Your old one will stop working.<br />
    <button type="button" class="btn btn-primary btn-sm" onclick={() => go('update')}>Update now</button></div>{/if}
  <div class="row">
    {#if st.st === 'again'}<button type="button" class="btn btn-primary btn-sm" onclick={() => { go('in'); note = 'If you changed your password on another device, use the new one.'; }}>Sign in again</button>
    {:else}<button type="button" class="btn btn-tonal btn-sm" disabled={st.st === 'busy'} onclick={again}>Sync now</button>{/if}
    {#if s.v}<button type="button" class="btn btn-tonal btn-sm" onclick={() => go('change')}>Change password</button>{/if}
    <button type="button" class="btn btn-tonal btn-sm" onclick={() => run('Signing out…', async () => { await acc.signOut(); onClose({ message: 'Signed out. Your data stays on this device.' }); })}>Sign out</button>
  </div>
  <div class="links"><button type="button" onclick={() => go('delete')}>Delete my online copy</button></div>

{:else if step === 'delete'}
  <p>This deletes the copy of your data saved online and signs you out here. <b>You can’t undo it.</b> What’s on your devices stays.</p>
  <p class="hint">Your email address stays registered, so you can sign in again later.</p>
  {#if err}<p class="err" role="alert">{err}</p>{/if}
  <p class="hint" role="status">{busy}</p>
  <div class="sheet-actions"><button type="button" class="btn btn-ghost btn-sm" onclick={() => go('account')}>Back</button>
    <button type="button" class="btn btn-primary danger" disabled={!!busy} onclick={() => run('Deleting…', async () => { await acc.deleteOnline(); onClose({ message: 'Online copy deleted' }); })}>Delete online copy</button></div>

{:else if step === 'update' || step === 'change'}
  {#if step === 'update'}<p class="hint">After this, sign in on your other devices with the new password.</p>{/if}
  {@render emailField(true)}
  {#if step === 'change'}{@render secret('Current password', () => old, v => (old = v), 'current-password')}{/if}
  {@render newPw('New password')}
  {@render showPw()}
  <p class="warn">If you forget it, your online copy can only be opened on a device that’s still signed in.</p>
  {@render acts('Save new password', () => go('account'))}
  {#if step === 'change'}<div class="links"><button type="button" onclick={forgot}>Forgot your current password?</button></div>{/if}
{/if}
</form>

<style>
  .acc { display: grid; gap: 14px; }
  .acc p { margin: 0; font-size: 14px; line-height: 1.5; }
  .acc .hint, small { font-size: 13px; color: var(--text-2); }
  .hint:empty { display: none; }
  .err.err { color: var(--neg-ink); }
  .f { display: grid; gap: 6px; font-size: 13px; font-weight: 500; color: var(--text-2); }
  .f input { width: 100%; min-height: 48px; padding: 10px 14px; font: inherit; font-size: 16px; color: var(--ink); background: var(--bg); border: 1.5px solid var(--field-border); border-radius: var(--r-sm); }
  .f input[readonly] { color: var(--text-2); }
  .chk { display: flex; align-items: center; gap: 10px; min-height: 32px; font-size: 14px; }
  .chk input { width: 20px; height: 20px; accent-color: var(--indigo); }
  .seg { display: flex; gap: 6px; }
  .seg button { flex: 1; min-height: 44px; border: 1.5px solid var(--field-border); border-radius: var(--r-sm); font-size: 14px; font-weight: 500; }
  .seg button[aria-pressed='true'] { background: var(--indigo); border-color: var(--indigo); color: #fff; }
  .opt { display: flex; gap: 12px; padding: 12px 14px; border: 1.5px solid var(--field-border); border-radius: var(--r-sm); font-size: 15px; font-weight: 600; }
  .opt:has(:checked) { border-color: var(--accent-ink); }
  .opt input { width: 20px; height: 20px; flex-shrink: 0; accent-color: var(--indigo); }
  small { display: block; font-weight: 400; }
  .em { font-size: 17px; overflow-wrap: anywhere; }
  .warn { font-size: 13px; line-height: 1.5; padding: 12px 14px; border-radius: var(--r-sm); background: var(--bg); border: 1px solid var(--rule); }
  .warn .btn { margin-top: 10px; }
  .links { display: grid; gap: 4px; justify-items: start; padding-top: 10px; border-top: 1px solid var(--rule); }
  .links button { min-height: 40px; font-size: 14px; font-weight: 600; color: var(--accent-ink); text-align: left; }
  .sheet-actions, .row { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
  .danger.danger { background: #B91C1C; color: #fff; }
  button:focus-visible, input:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
</style>
