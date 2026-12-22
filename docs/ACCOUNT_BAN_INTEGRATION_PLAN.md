# Plan: using Supabase's own account ban for suspensions and deactivations

Status: **a plan only. Nothing in this document has been built, run or published.** Written for the Control Room, Stage 03.
Everything said below about how Supabase behaves was read from Supabase Auth's public source code (the `supabase/auth` project on
GitHub, `master`, fetched 2026-12-22) and its documentation, not from memory. Nothing was tried against a live Supabase project.

## 1. The limitation today, in plain words

Stage 03 stops a suspended or deactivated person **inside SONORA's own website**: every page, form and API route of the app treats
them as signed out and shows them the "account restricted" page. That is real and tested.

But SONORA is only one of the doors. **Supabase itself, the service that holds the accounts and the data, does not know the
person is suspended.** So:

| Door | Today, for a suspended person |
| --- | --- |
| SONORA pages, forms, API routes | **Blocked** (within 15 seconds of the suspension) |
| Signing in (Supabase Auth) | **Works**: they get a normal session, then SONORA shows the restricted page |
| Talking to the database directly (the public Supabase address plus the person's own login token, which SONORA's public code makes possible for anyone technical) | **Works**, limited to what ordinary members may do: post messages, create rooms and playlists, like songs, change their own profile |
| Live connections already open (rooms, chat) | **Keep working** until their token runs out (up to an hour), and can be reopened with a fresh login |

This needs a technical person who deliberately bypasses the website, so it is a low-probability gap, not an everyday one. It is
still a gap: a suspension should mean "cannot act", not "the website is polite about it".

## 2. What Supabase's own ban is

Supabase Auth has an `auth.users.banned_until` column. While the time in it is in the future, the account is **banned**; when the time
passes, the ban ends by itself. Setting it through Supabase's admin API (`ban_duration`) does exactly one thing in the source code:
it writes that column (`user.Ban(...)` then `UpdateOnly(u, "banned_until")`). It does not touch sessions.

Where Supabase Auth refuses a banned account (each is a `IsBanned()` check in the source):

- password sign-in (answer: `user_banned`, and it is checked **before** the password, see section 7);
- exchanging a refresh token for a new access token ("Invalid Refresh Token: User Banned");
- email links, one-time codes and magic links;
- "sign in with Google/…" (external providers) and passkeys;
- **every authenticated Auth API call, even with an access token issued before the ban** (the source comment reads "Reject banned
  users who still hold an access token issued before the ban"). SONORA identifies the signed-in person with `supabase.auth.getUser()`
  on every request (`src/lib/auth/session.ts`), which is one of those calls. So **a ban stops SONORA's own server at once**, with no
  15-second delay.

Where it does **not** reach, because these services only check the token's signature and expiry and never ask Auth:

- the database's REST interface (PostgREST), Realtime and Storage, **while the person's current access token has not expired**.
  Supabase's documentation describes access tokens as lasting "between 5 minutes and 1 hour"; the default is one hour. A banned person
  cannot get a new one, so the window closes by itself.

So a ban turns "works indefinitely" into "works for at most the remaining life of one token".

## 3. What each option closes

| | Sign-in | Token refresh | SONORA's server | Direct database calls | Live connections |
| --- | :-: | :-: | :-: | :-: | :-: |
| Today (Stage 03 as built) | open | open | closed | open, indefinitely | open, indefinitely |
| **A. Add the Auth ban** (recommended) | closed | closed | closed, instantly | open for up to one token's life | open for up to one token's life |
| B. A, plus shorter token life (e.g. 10 minutes) | closed | closed | closed | open for up to 10 minutes | open for up to 10 minutes |
| C. B, plus "restricted people cannot write" rules on the member tables | closed | closed | closed | **closed at once for every write** (reads of public data stay open) | writes closed at once |

Recommendation: **A now-ish, B immediately (it is one dashboard setting), C later as its own reviewed stage** if you want a hard
guarantee. C touches every member table, so it deserves its own plan and tests.

## 4. How to set the ban without giving the website a master key

Two ways to write `banned_until`:

1. **From inside the database, in the same transaction as the suspension (recommended).** The suspend, restore and deactivate functions
   already run as the database's owner. They would also set `auth.users.banned_until`. Advantages: all or nothing in one
   transaction; **no new secret anywhere**; no change to the rule that the website holds no service-role key (a test enforces it).
   Precedent in this project: migration 21's account deletion already writes to `auth.users` from a function (it is not live yet, so
   that is a precedent in the code, not a proof on your database). Risk: Supabase does not promise that its `auth` tables stay as
   they are. The `banned_until` column has been there for years and its meaning is what the source says today, but a future
   Supabase change could surprise us, which is why section 6 fails visibly instead of silently.
2. **Through Supabase's admin API from a Server Action.** Officially supported, but it needs the `service_role` key (which bypasses all
   security) in the website's server settings, it makes two systems that can disagree (database says suspended, Auth says not, if the
   second call fails), and our own test forbids service-role keys in the code. Not recommended unless Supabase changes the column.

The rest of this plan uses option 1.

## 5. The design (what a later migration 27 would do)

New column `user_account_status.auth_ban_until` ("the value I wrote into Supabase's ban column, so I only ever undo my own ban"). New
private function `private.sync_auth_ban(user, until, kind)`:

- **Suspend (1 to 365 days):** `banned_until = suspended_until` (the same instant the app uses, so both end together with no clock
  job). A shorter or longer re-suspension overwrites it.
- **Deactivate:** `banned_until = now() + 100 years` (Supabase's own documentation example is "ban a user for 100 years").
- **Restore / reactivate:** clear `banned_until` **only if it still equals the value we wrote**. If someone banned that person by hand
  in the Supabase dashboard, we leave their ban alone.
- **Expiry:** nothing to do; Auth compares the same timestamp to the clock.
- It never reads or writes any other `auth` column, and never touches sessions or refresh tokens (the real admin API does not either).

**If the ban cannot be written** (a permission error, or Supabase changes the table): the suspension **still happens** inside SONORA
(an urgent abuse response must not fail because of a vendor detail), the history row and the audit entry are marked
`auth_ban: "failed"`, and the profile page shows an amber line: "Suspended in SONORA. Supabase's own ban could not be applied." The
alternative (refuse the whole action) is safer against silent gaps but makes every suspension fail if the column ever changes; that is
your decision, see section 9.

The app-level gate from Stage 03 **stays** as a second lock (belt and braces). It also remains the fallback in the case above.

## 6. What changes for the person who is suspended

Today they sign in and read a page that says when the suspension ends. With the ban, **Supabase refuses the sign-in itself**, so they
never get a session and that page cannot identify them. The sign-in form would say something like: "This account is suspended or has
been deactivated. If you think this is a mistake, contact support." (with the existing contact link), **without the end date**. This is
the one visible trade-off. Options:

- accept it (simplest, recommended); or
- ban only deactivations and long suspensions, and keep the end-date page for short ones (more code, two behaviours to explain); or
- keep Stage 03 as it is.

## 7. Things to know before choosing

- **Supabase checks the ban before the password**, so someone typing any e-mail address into the sign-in form learns whether that
  account is banned. A banned account is not secret information about a real person's password, but it does reveal "this e-mail has an
  account and it is banned". Low value, inherent to Supabase.
- Banning an administrator also ends their Control Room access at the Auth level (already true at the database level in Stage 03).
- A person who deletes their own account removes their suspension with it (unchanged by this plan).
- Nothing here reads, hides or deletes the person's content: their profile, playlists and messages stay as they are.

## 8. Step by step, with a stop sign after every step

Nothing below happens without your word. I do not hold your database credentials and I never run SQL on your project.

1. **Now:** publish Stage 03 as built (per `docs/ADMIN_STAGE_03_PRODUCTION_READINESS.md`). The app-level gate is already a real
   improvement and needs no ban.
2. **Make the token life shorter (a dashboard setting, reversible, 2 minutes):** Authentication, then the sessions/JWT settings (the
   menu name has changed over time), "JWT expiry" from 3600 down to 600 seconds. Costs a few more silent refresh requests, nothing a
   member would notice.
3. **Read-only check on your live project (you paste one query; it changes nothing):**
   `select has_column_privilege('postgres', 'auth.users', 'banned_until', 'UPDATE') as can_write_ban, (select count(*) from auth.users where banned_until is not null) as already_banned;`
   Expect `true` and `0`. If it says `false`, option 1 is impossible and we stop and talk about option 2.
4. **A rehearsal with the real Supabase Auth, away from your real members:** you create a free, empty Supabase project (a second one,
   no real data; I will not ask for its keys, it only needs your hands in the dashboard), I give you the SQL to paste, and we prove
   with a real login: sign-in is refused with `user_banned`, a refresh is refused, `getUser` with the old token is refused, a direct
   database call with the old token **still works** (this documents the residual window), and clearing the ban restores everything.
   This is the step that turns "read from the source code" into "seen working". If you would rather not create a second project,
   the alternative is the same trial on your real project with a second account of your own (riskier: it touches production Auth).
5. **I write migration 27 and its rollback** (new column, `sync_auth_ban`, hooks in suspend, restore and deactivate, a check script
   like `supabase/checks/26_*.sql`), with database tests for: ownership of the ban (restore never clears a foreign ban), the 100-year
   deactivation, extension and shortening, expiry, the "ban failed" path, and permissions (nothing new reachable from a browser). The
   test database already has a `banned_until` column for this. You review it before anything runs.
6. **Run migration 27 on your project** (you, in the SQL Editor, after the before-check), run the after-check, then repeat the
   rehearsal in section 8 step 4 once on the real project with a second account of your own, and restore it.
7. **Sign-in message** (a small change in the sign-in form, where Supabase's `user_banned` is mapped to the sentence in section 6).
8. **Optional, later, its own stage:** "restricted people cannot write" restrictive policies (option C).

Undoing step 6: the rollback clears every ban this feature wrote (only those whose value we recorded) and drops the new column and
functions; Stage 03 keeps working on its own.

## 9. Decisions I need from you (only when you want to go ahead)

1. Use the database-side approach (option 1) rather than the admin API with a service key? (Recommended: yes.)
2. Accept that a banned person sees a generic sign-in message instead of the end date? (Recommended: yes.)
3. If Supabase's ban cannot be written, should the suspension still go ahead inside SONORA and say so (recommended), or be refused?
4. Rehearse on a free second Supabase project (recommended) or on your real project with a second account of yours?
5. Lower the token life to 10 minutes (recommended) or another value?

## 10. A sketch of the core function (untested design, for review only; it is not in the repository's migrations)

```sql
-- Writes Supabase Auth's ban column for an account and remembers what it wrote. Never raises: the caller records the outcome.
create or replace function private.sync_auth_ban(p_user uuid, p_until timestamptz)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_until is null then
    -- Lift only OUR ban: the value must still be the one we recorded.
    update auth.users u set banned_until = null
     where u.id = p_user and u.banned_until is not distinct from
           (select s.auth_ban_until from public.user_account_status s where s.user_id = p_user);
  else
    update auth.users u set banned_until = p_until where u.id = p_user;
  end if;
  return 'applied';
exception when others then
  return 'failed';
end;
$$;
```

(The real version would also record `auth_ban_until` on the status row, be called from suspend, restore and deactivate after their
own checks, and have its permissions and tests like every function in migration 26.)
