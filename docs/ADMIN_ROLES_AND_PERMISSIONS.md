# Control Room roles and permissions

One person has at most one role. A normal member has none.

| Section | super_admin | admin | moderator | content_manager | support |
| --- | :-: | :-: | :-: | :-: | :-: |
| Dashboard, own account | yes | yes | yes | yes | yes |
| Users & Accounts | yes | yes | | | yes |
| Listening Rooms | yes | yes | yes | | yes |
| Music & Library, Playlists | yes | yes | | yes | |
| Social Activity, Moderation | yes | yes | yes | | |
| Analytics, Integrations, Notifications, System | yes | yes | | | |
| Read the audit log | yes | yes | | | |
| Give or take a role | yes | | | | |

The list the web app uses is `src/features/admin/roles.ts`. The database enforces
the same rules in its functions, and `tests/db/admin-foundation-migration.test.ts`
calls every function as every role to keep the two the same.

## Rules

- No browser can insert, change or delete a row in `admin_roles`.
- Only a super admin can give or take a role, through `admin_set_role`, and never
  their own. So there is always at least the super admin who is acting.
- The role belongs to the account (its id), not to the email address. Changing the
  address keeps the role.
- Hiding a menu item is tidiness. The database is the lock.

## The first administrator

Nobody is an administrator until this is done by hand, by the database owner.

1. Run `supabase/migrations/20261221100000_admin_foundation.sql` in the Supabase
   SQL Editor (after migration 23).
2. Make sure you have a SONORA account for your email address (sign up as usual).
3. In the SQL Editor, run this with your own address in place of the placeholder:

```sql
insert into public.admin_roles (user_id, role)
select id, 'super_admin' from auth.users where lower(email) = lower('you@example.com')
on conflict (user_id) do update set role = excluded.role, updated_at = now()
returning role;
```

It should show one row, `super_admin`. "Success. No rows returned" means no
SONORA account has that address, and nothing changed.

4. Open `/admin/login` and sign in with your SONORA email and password.

Your address is deliberately not written in any file: the repository is public.

User management has its own, fuller table (who may see e-mail addresses, warn, suspend, deactivate, change roles, export; the rank rules): [docs/USER_MANAGEMENT_PERMISSIONS.md](USER_MANAGEMENT_PERMISSIONS.md). Note that moderators now open the member directory (without e-mail addresses).

## What the Overview shows each role

The Overview's three functions (migration 25) are called by every role, but what comes back differs: the live rooms list
is for super admins, admins, moderators and support; in the activity feed each role sees only the kinds of event of the
sections it may open (support: new members and rooms; moderators: rooms; content managers: songs and playlists; super
admins and admins: everything). A private room's name, its owner and its music, and the owner of a private playlist,
are never sent to anyone.

## Removing an administrator

Signed in as a super admin there is no screen for this yet. In the SQL Editor:

```sql
delete from public.admin_roles where user_id = (select id from auth.users where lower(email) = lower('them@example.com'));
```

## Undo

`supabase/rollbacks/20261221100000_admin_foundation.down.sql` removes the tables
and functions, which deletes the list of administrators and the audit log.
