# Turning on "Sync across devices" (Supabase, free tier)

Setu encrypts each user's data on their device before upload, so the server only ever stores unreadable blobs.

## 1. Create the project (about 5 minutes)
1. Sign up at **supabase.com** → **New project**. Pick a region in the **EU (e.g. London / Frankfurt)**. Any database password is fine (Setu doesn't use it).
2. **Project Settings → API**: copy the **Project URL** and the **anon public** key. (Never share the `service_role` key.)

## 2. Create the table (SQL Editor → New query → paste → Run)
```sql
create table public.vaults (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  salt       text not null,
  data       text not null,
  updated_at timestamptz not null default now()
);
alter table public.vaults enable row level security;
create policy "read own vault"   on public.vaults for select using (auth.uid() = user_id);
create policy "create own vault" on public.vaults for insert with check (auth.uid() = user_id);
create policy "update own vault" on public.vaults for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "delete own vault" on public.vaults for delete using (auth.uid() = user_id);
```

## 3. Email sign-in
1. **Authentication → Sign In / Providers → Email**: enabled. Leave "Confirm email" on, and leave password rules at "no required characters": the app sends a key made from the password, not the password. Leave "Require current password when updating" off, or changing a password fails.
2. **Authentication → URL Configuration → Site URL**: `https://myselfsislam.github.io/setu/`. Links in emails open the app there.
3. Recommended: **Project Settings → Authentication → SMTP** with your own email provider (the built-in one sends only a few emails an hour).

## 4. Where it is in the code (since 20 December 2026)
Project `bdufafdctkrjakmixsuq` (EU West). The address and the public `anon` key are in `src/lib/sync/client.ts`; the address is also allowed in `scripts/csp.mjs`. The anon key is safe to publish: row-level security lets each signed-in person reach only their own row.

- **Password → two keys** (`src/lib/sync/crypto.ts`): PBKDF2-SHA256, 600,000 rounds, salted with the email, then HKDF. `auth` is sent as the Supabase password. `wrap` stays on the device and opens the random vault key.
- **`vaults.salt`** holds `{"v":2,"id":…,"w":[…]}`, the vault key wrapped by `wrap`. `id` names this online copy: a device merges without asking only if it was in sync with the same one. A plain salt means an account from the old app, where the password itself was sent and was the key.
- **Changing a password** saves the data under a new key that both passwords open, then changes the sign-in, then removes the old way in. Stopping anywhere leaves one password that works.
- **The session** in `setu-sync` keeps the old app's format, so devices that signed in there stay signed in. The old app was removed on 2026-12-20.
- Tests: `tests/unit/sync.test.ts`, and `tests/account.py` through checklist line 9.
