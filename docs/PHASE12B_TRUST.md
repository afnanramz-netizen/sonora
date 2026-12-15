# SONORA Phase 12B: trust

**Status:** built and tested 2026-12-15, **waiting for your approval. Nothing is committed (12A and 12B are still uncommitted together), nothing is pushed or deployed, and migration 21 has NOT been run on your Supabase project.** This is step 12B of [PHASE12_AUDIT_AND_PLAN.md](PHASE12_AUDIT_AND_PLAN.md), done with your recommended answers (deletion removes your own messages and files and the rooms you host, with no grace period; operator facts are marked gaps until you give them).

## 1. The short version

| Part | What was done | Result |
| --- | --- | --- |
| **Six legal and help pages** | `/privacy`, `/terms`, `/community-guidelines`, `/cookies`, `/copyright`, `/contact`. Written from what SONORA actually does, linked from the footer and the sign-up form. **Every one is marked "Draft" and has visible gaps** for facts only you can give. | Tested by rendering each page and checking it against the code (the Cookies page is checked against every cookie and local-storage key in the source). **Not reviewed by anyone qualified.** |
| **Delete account** | Settings, Account. You give your password, type your username and tick a box; the app removes your files through Storage, then the database removes the account and everything that depends on it. | Database part tested hard in an embedded Postgres (below). **Never run on a live project.** |
| **Download my data** | Settings, Account. One JSON file of everything held about you; other people appear only by username and what they wrote is left out. | Tested (contents, no one else's words, three an hour). Not run live. |
| **Report a person, report a message** | "Report" on a profile's menu and on every other person's message. Reports are readable only by you, in the dashboard. | Tested (who may report whom, rate limits, nobody else can read them). Not run live. |
| **Moderation routine** | [MODERATION.md](MODERATION.md): a daily two-minute routine, queries to read and clear reports, what to do for each decision, how to find files left behind. | Every SQL block in it is run against the real tables by a test. |
| **Migration 21** | `supabase/migrations/20261215100000_account_trust.sql` (two tables, five functions) and a rehearsed rollback `supabase/rollbacks/20261215100000_account_trust.down.sql`. | Applied and rolled back in the test database; **you run it, when you say so.** |

## 2. What deleting an account removes (and what it cannot)

| Removed | How |
| --- | --- |
| Profile, picture, cover, library (likes, recent plays, saved albums, followed artists), playlists, privacy and notification settings, friends, follows, blocks, listening record, achievements, feed items and reactions, notifications | Cascades from the account (every foreign key to the account either deletes or forgets it; a test fails if a future migration adds one that would block it) |
| **Messages you wrote** (in rooms and in direct conversations), reactions, mentions, files you uploaded | Messages cascade; files are removed through Storage first |
| **Every room you host**, with its queue, members' places, chat and files | Cascades; files in those rooms (including other people's) are removed through Storage first |
| **Direct conversations: deleted for BOTH people** | The conversation belongs to both accounts, so it goes when either leaves. **What the other person wrote is deleted too.** This is stated in the confirmation, the Privacy Policy and the Terms. It is the one place where deleting your account deletes something that was also someone else's: tell me if you want a different rule (keeping their half would need a schema change). |
| Room history lines that name you, invite links you made in other people's rooms | Cleaned by the function (these have no foreign key); links are switched off first |
| Reports you filed | Stay, **without your name** (so abuse is still dealt with). Reports about you go with you |
| Notifications other people received because of you | Stay, without your name |
| The sign-in session and Spotify cookie in this browser, and the saved queue, recent searches and emoji on this device | Cleared |

**Cannot remove:** files **other people** uploaded into a direct conversation with you (Storage lets only the uploader delete a chat file). They sit in a private folder nobody can open; [MODERATION.md](MODERATION.md) section 7 has the query that finds them. **Backups:** none exist today, so nothing lingers there; the Privacy Policy says it will be updated before backups start.

**Two safeguards in the database itself** (someone who stole a session could call the function directly and skip the app): the person must pass their own username, and must have signed in with their password in the last 10 minutes. The app causes that sign-in by checking the password right before. **This depends on Supabase updating `last_sign_in_at` on every password sign-in, which I could not test without a live project**: if it does not, deletion is refused (safe, but the feature would not work); it can never delete by mistake.

## 3. The drafts: what is missing, and what they promise

**Gaps you must fill in** (one file, [src/config/legal.ts](../src/config/legal.ts); until then every page shows a marked gap, and `legalMissing()` lists them):

1. Who operates SONORA (a name, yours or a project's).
2. The country whose law applies.
3. **A support email address made for SONORA.** I will not use your personal address and none appears anywhere.
4. The minimum age.
5. `review: "reviewed"`, which you set **only after** a person qualified for your country has read the pages. It removes the draft banner and nothing else.

**What the drafts promise, which you must be able to keep** (change the words if you cannot):

- A person reads every report; private content is read **only** to look into a report, keep SONORA secure or comply with the law; the person reported is never told who reported them. (The pages give no deadline. [MODERATION.md](MODERATION.md) suggests the same day for danger and two days for harassment: that routine is yours to keep.) The Contact page says you aim to reply "within a few working days", and the Copyright page says a rights holder's notice is looked at "promptly".
- Data requests answered within about 30 days; resolved reports deleted after 12 months (a monthly query in MODERATION.md).
- Changes that matter are announced in the app first.
- No advertising, no analytics and no tracking cookies, and no marketing email. **If you add Sentry or any analytics later, update the Privacy and Cookies pages first.**
- "SONORA does not keep backups today" and "Vercel's servers, currently in the United States": both change when you buy backups or move the function region to Seoul.
- Sexual content involving minors is reported to the authorities.

**Facts that the pages carry because the providers' rules require them:** the YouTube Terms of Service and Google Privacy Policy links and "SONORA uses YouTube API Services", and "not affiliated with Spotify, YouTube or Google". GIPHY's "Powered by GIPHY" was already in the picker.

**Not verified:** cookie lifetimes (the sign-in cookie says "up to 400 days", Supabase's default; I read it from the library, not from a live browser), Vercel's log retention (the Privacy Policy says "to be confirmed"), and every legal statement.

## 4. Reporting and moderation

Reports about rooms already existed. There are now reports about **people** (profile menu) and **messages** (the tools on each message that is not yours). Rules, enforced in the database: you can only report someone you could already see or meet (a public profile, someone in your room or conversation, or a friend request), so it cannot be used to find out who has an account; 10 person reports and 20 message reports an hour; one open report per person or message; for a message, a **copy of what it said is kept** (people delete messages after being reported). The browser has no right on the report tables at all.

**There is no admin screen, and a new report on a person or message notifies nobody.** You read them in the Supabase dashboard ([MODERATION.md](MODERATION.md)). That is deliberate (SONORA has no secret key, so no page of it could read everyone's data) and it is the biggest practical gap of this step: **if you do not look, nobody does.** When monitoring is attached in 12F, "open reports" is the first alert to add.

## 5. Migration 21

Two tables (`user_reports`, `message_reports`), five functions (`report_user`, `report_message`, `export_my_data`, `my_storage_objects`, `delete_my_account`). No existing table, function or policy is changed. Nothing in it deletes anything until a person uses "Delete account". **Run order:** take a fresh export first ([BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md)), run it (best: on the test project first), read it back, then publish the code. **The code copes without it:** until it is run, Delete, Download and Report answer "not available yet" (a test pins this wording). Say "Copy migration 21" when you want it on your clipboard; I will not run it.

## 6. Files

**Created:** `supabase/migrations/20261215100000_account_trust.sql`, `supabase/rollbacks/20261215100000_account_trust.down.sql`, `src/config/legal.ts`, `src/features/legal/{components/legal-document.tsx, content/{privacy,terms,guidelines,cookies,copyright,contact}.tsx}`, six pages under `src/app/(marketing)/` (`privacy`, `terms`, `community-guidelines`, `cookies`, `copyright`, `contact`) and `account-deleted`, `src/features/account/{actions.ts, components/{account-data-section,delete-account-dialog,download-data-button,clear-device-data}.tsx}`, `src/app/api/v1/account/export/route.ts`, `src/lib/account/{schemas,files,failures}.ts`, `src/features/reports/{actions.ts, components/report-dialog.tsx}`, `src/lib/validation/reports.ts`, `docs/MODERATION.md`, `docs/PHASE12B_TRUST.md`, and tests `tests/db/account-trust-migration.test.ts`, `tests/unit/{legal,account-files,account-rules,account-order}.test.ts`.

**Modified:** `src/components/layout/site-footer.tsx` (a "Legal and help" column), `src/features/auth/components/signup-form.tsx` (real links, draft note), `src/features/settings/components/settings-view.tsx` (Your data, Delete account), `src/features/social/components/profile-actions.tsx` and `src/features/messaging/components/{message-bubble,chat-panel}.tsx` (Report), `src/app/sitemap.ts`, `src/config/foundation-status.ts`, `tests/db/{supabase-stub.sql, rollback-rehearsal.test.ts}`, `tests/unit/{seo,route-protection}.test.ts`, `tests/e2e/{public-pages,search-and-sharing,protection}.spec.ts`, `docs/{MIGRATION_ROLLBACK,SECURITY_PLAN,PRODUCTION_READINESS,DEVELOPMENT_PROGRESS,PHASE12_AUDIT_AND_PLAN}.md`, `README.md`, `CHANGELOG.md`.

**Tables:** two new (no rights for the browser, Row Level Security on). **Storage:** no change (buckets and policies as before). **New settings:** none. **New dependency:** none.

## 7. What was tested

| Check | Result |
| --- | --- |
| Types, style | clean |
| Unit and database tests | **3,113 tests in 126 files, all passing** (was 2,998 in 121; +115) |
| Browser tests (Chromium, desktop and phone) | **178 passing** (was 106; the new pages are in the accessibility, sideways-overflow and search-tag checks, plus the signed-out download checks) |
| `npm audit` | 0 vulnerabilities |
| **Account deletion, in a database with every migration** | refuses a wrong or missing username, a sign-in older than 10 minutes, and a visitor; deletes only the caller; after a deletion **no row of any table mentions the person** (every uuid column of every table is scanned), while the other people's profiles, rooms and messages are untouched; hosted rooms and the person's messages are gone; the direct conversation is gone for both; notifications others received keep but forget the actor; invite links are switched off; no trigger on any table blocked the cascade (this was the main risk) |
| **Guards for the future** | every foreign key to a sign-in record must delete or forget it, or the test fails; the only uuid columns without a foreign key are pinned to a short list |
| Export | holds only the caller's rows; bob's words appear nowhere in alice's file (rooms, direct messages, notification previews, files); three an hour |
| Reports | who may report whom, duplicates, rate limits, the message copy, reporter forgotten when their account goes, nothing readable by the browser (also on a database where new tables start open, as on Supabase) |
| File removal routine | paging, strays in picture and room-cover folders, removal in batches, any failure stops everything, a wrong-shaped answer is refused, an endless list is cut off |
| Legal pages | each renders with one heading, the draft banner, a working contents list, and a **marked gap wherever a fact is missing**; with facts filled in and "reviewed" the banner and gaps disappear; no email address of anyone in the config file; the Privacy Policy names every company, carries YouTube's required notices and states the deletion rules exactly as the app does |
| Moderation routine | every SQL block in MODERATION.md runs against the real tables; the queue shows one open report of each kind |
| **26 deliberate breaks** (skip the username check, skip the recent sign-in, leave room history lines, leave invite links working, anyone can report anyone, no membership check, report your own message, export everyone's messages, other people's words in notifications, anyone's files in the list, export callable by visitors, report tables readable, no message copy, the delete that does not delete, file errors ignored, no redirect, optional tick, "reviewed" without review, a personal address in the config, no footer links, a cookie forgotten, a promise dropped, sitemap and report button removed, a false backup claim, the old disabled button) | **All 26 caught.** Two were missed at first (the footer link list; a table-rights check that needed a database that starts open) and the tests were strengthened |
| The new dialogs | Opened in a **temporary preview page** (since deleted) at desktop and phone size, dark and light: the automated accessibility audit found nothing (names, contrast, targets, controls), and I looked at them. One finding fixed: the report reasons said "the room targets people" for a person; they are now worded for a person and a message |
| **Rehearsal of GitHub's checks**, clean copy, no `.env.local`, placeholder settings only | types, style, all tests, build and all 178 browser tests passed (on this computer's Node 26; GitHub will use Node 22; never run on GitHub itself) |

## 8. Not tested, said plainly

- **Migration 21 has never run on Supabase.** It runs in an embedded Postgres, which is not Supabase. In particular: that `delete from auth.users` inside the function works as expected under Supabase's own permissions (it is the common pattern, but I have not seen it work on your project), and `last_sign_in_at` (section 2).
- **Nothing signed-in was exercised in a browser.** Delete, Download and Report need a signed-in account; I will not create or use one on your production project, and the test project does not exist yet. Their server code is covered by unit tests (the order of the steps is pinned) and the database part by the tests above, but **the signed-in buttons themselves, the real Storage removal and the download of a real file are for 12C**, on the test project.
- **The legal text is a draft, not legal advice**, and I cannot judge whether it is right for your country.
- Real people reading reports, and how long it takes, obviously.
- The export is capped (10,000 messages, 5,000 recent plays and listening tracks, 1,000 notifications); a person above that gets a file that says exactly what was cut.

## 9. What is yours to do

1. **Read the six pages** (run `npm run dev`, or ask me to show screenshots) and tell me what is wrong or missing in plain words.
2. **Send me the four facts** (who operates SONORA, the country, a support address made for SONORA, the minimum age) and I will put them in `src/config/legal.ts`. Do not send a personal address you do not want on a public page.
3. **Get the pages reviewed** by someone qualified for your country before launch, then I flip `review` to `"reviewed"` on your word.
4. **Decide the one rule I flagged:** direct conversations are deleted for both people when either deletes their account. If you prefer something else, say so now; it changes the database design.
5. **Say "Copy migration 21"** when you are ready (after the test project exists is best), then run it yourself in the SQL Editor.
6. Turn on the daily look at reports ([MODERATION.md](MODERATION.md)); there is no notification.

## 10. The decision

Approve 12B, then I start 12C (the test project: migrations, multi-account end-to-end tests with a fake microphone and screen, security tests, the first real tests of everything above, and the load tests that were 11E). 12C needs the test Supabase project from you. Commit and push only on your word.
