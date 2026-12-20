# Control Room, Stage 01: report

Built on the branch `admin-stage-01`, from `main` (`10044f1`), and published on
the owner's word on 2026-12-20. The owner ran migration 24 (confirmed on the live
database: the new functions exist and are closed to signed-out visitors) and the
first-administrator statement (one row, as reported by the owner).

## What is done

- `/admin` inside the website: its own sign-in, protected frame, dashboard,
  account settings, and ten pages that say they are not built yet.
- Role system with five roles, enforced by the proxy, the pages, the actions and
  the database. Audit log foundation.
- Sidebar (folds away; a drawer on small screens), header with breadcrumb and
  account menu; search and notifications say they are not built.
- A Control Room link inside SONORA for administrators only.
- Change email and change password, each asking for the current password.

## Database

One new migration, `20261221100000_admin_foundation.sql` (two tables, one policy,
twelve functions), with its rollback. No existing table, function or policy is
changed, and no old migration is edited.

## Testing actually run

| Check | Result |
| --- | --- |
| Type check, code style, production build | clean |
| Unit and database tests | 3,371 passed (includes: every admin function as every role; nobody can give themselves a role; the proxy's redirects; rollback) |
| Browser tests, Chromium | 238 passed, 2 skipped |
| Browser tests, Firefox and Safari's engine | 349 passed, 11 skipped |
| Signed-in Control Room, Chromium, Safari's engine, Firefox | 56 of 56 in each, **against a local stand-in for Supabase with made-up accounts** |
| Secret keys in browser files | none found (also a browser test) |

The signed-in run covered: wrong password; a normal member turned away; landing on
the requested page; every menu item; the folded menu; the header and keyboard;
email and password changes; the SONORA link; "Unavailable" numbers; sign-out; a
moderator's limits; an ended session; phone and tablet layouts; behaviour before
the migration.

## Not tested

- **A successful administrator sign-in on the real project** had not been seen
  when this was published. Signing in is the owner's to do.
- The real email-change emails, a real phone or tablet, a screen reader.

## Known limitations

- **One password.** The Control Room uses your SONORA password. There is no
  separate admin password and no second step (two-factor) yet.
- **Sign-in limit.** 8 tries in 10 minutes per address and email, kept in each
  server's memory, on top of Supabase's own limits. No CAPTCHA.
- **Changing email** depends on Supabase sending the confirmation links. With the
  built-in sender, only addresses belonging to your Supabase organisation receive
  mail, so a new address may never get its link until you set up your own sender.
- "Total Music Plays" counts room listens of 2 minutes or more, nothing else.
- The greeting is the fixed text from the brief ("Good evening"), whatever the time.
- Search, notifications and ten sections are not built.
- Roles are given by SQL; there is no screen yet.

## Running it locally

```bash
npm run dev
```

Then open `http://localhost:3000/admin/login`. The local copy uses the same
Supabase project as the live site, so the migration and the first-administrator
step are needed once for both.

## The existing SONORA

The member app, its sign-in and its public pages pass the same tests as before.
The changes to existing files are: the proxy's `/admin` rule, the admin link in the
signed-in layout and menus, one more accepted email-link type (`email_change`),
one row on the Cookies page, and the safety test taught about the admin actions.

## Remaining work (later stages)

Users and accounts, rooms, music, playlists, social, moderation, analytics,
integrations, notifications, system health and the audit-log screen, role
management, and two-factor sign-in for administrators.
