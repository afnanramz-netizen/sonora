# SONORA: moderation routine

Written 2026-12-15 (Phase 12B). **This is a routine for you, the person who runs SONORA.** I cannot read reports for you, and nothing here is automatic: SONORA has no admin screen on purpose (it has no secret "service" key, so no page of SONORA could ever read everyone's data). You read reports in the **Supabase dashboard**, and every SQL block below was run against the real database layout by a test (`tests/db/account-trust-migration.test.ts`, "the moderation routine"). They have **not** been run on your live project.

## 1. The routine

| When | What |
| --- | --- |
| **Every day while SONORA is in early access** (two minutes) | Run the **queue** query (section 3). Anything open? Read it. |
| **Same day** | Anything about a child, a threat, self-harm, or something illegal. Act first (section 4), think after. |
| **Within 2 days** | Harassment, hate, impersonation. |
| **Within a week** | Spam, "inappropriate", "something else". |
| **Monthly** | Delete resolved reports older than the retention period (section 6). Look for files left behind (section 7). |

Nobody is told automatically that a report arrived: **a new report on a person or a message does not notify you.** (A report on a *room* notifies that room's host, not you.) If you do not look, nobody does. When you have a monitoring service (Phase 12F), an alert for "open reports" belongs there.

## 2. What the three kinds of report hold

| Table | Filed by | What it holds |
| --- | --- | --- |
| `room_reports` | "Report" on a public room | the room, the reason, a few words, status |
| `user_reports` | "Report" on a person's profile | the person, the reason, a few words, status |
| `message_reports` | "Report message" on a message | the person who wrote it, **a copy of the message at that moment**, which room or conversation, the reason, a few words, status |

Reasons: spam, inappropriate, harassment, hate, illegal, other. Status: `open`, `reviewed`, `dismissed`. **The reported person never sees who reported them**; the reporter is a name only in these tables. If the reporter's account is later deleted, the report stays without a name. If the reported person's account is deleted, their reports go with it.

Reading private messages: a message report contains a message from a private conversation **because the person in it chose to send it to you**. Read only what the report is about; do not browse the conversation. (The Privacy Policy promises exactly this: private content is read only to look into a report, keep SONORA safe, or comply with the law.)

## 3. Reading the queue

Supabase dashboard, **SQL Editor**, paste, run. These only read.

```sql
-- Every open report, newest first, with names.
select 'room' as kind, rr.created_at, rr.reason, rr.details,
       r.name as about, rp.username as reporter, rr.id
  from public.room_reports rr
  join public.rooms r on r.id = rr.room_id
  left join public.profiles rp on rp.id = rr.reporter_id
 where rr.status = 'open'
union all
select 'person', ur.created_at, ur.reason, ur.details,
       ap.username, rp.username, ur.id
  from public.user_reports ur
  left join public.profiles ap on ap.id = ur.reported_id
  left join public.profiles rp on rp.id = ur.reporter_id
 where ur.status = 'open'
union all
select 'message', mr.created_at, mr.reason, mr.details,
       ap.username || ': ' || left(mr.message_body, 200), rp.username, mr.id
  from public.message_reports mr
  left join public.profiles ap on ap.id = mr.reported_id
  left join public.profiles rp on rp.id = mr.reporter_id
 where mr.status = 'open'
order by created_at desc;
```

```sql
-- How many reports each person has had (open or not): is this a pattern?
select p.username, count(*) as reports,
       count(*) filter (where status = 'open') as open_reports
  from (
    select reported_id, status from public.user_reports
    union all
    select reported_id, status from public.message_reports
  ) x
  join public.profiles p on p.id = x.reported_id
 group by p.username
 order by reports desc
 limit 50;
```

## 4. Acting

SONORA gives you no button for these. Each is a deliberate step in the dashboard, and **I have not tested any of them on your live project**: try them first on the test project (Step 12C).

| You decide | How |
| --- | --- |
| **Nothing is wrong** | Mark the report dismissed (below). |
| **Remove a message** | `update public.messages set deleted_at = now(), body = '' where id = '<the message id>';` (the copy kept in the report stays). Files attached to it stay in storage until you remove them (section 7). |
| **Close a room** | `update public.rooms set status = 'closed', closed_at = now() where id = '<the room id>';` |
| **Stop someone using SONORA** | Dashboard, **Authentication, Users**, find them, **Ban user** (it keeps their data and stops sign-in). |
| **Delete someone's account** | Dashboard, **Authentication, Users**, delete. Everything that depends on the account goes with it (same as the person deleting it themselves) **except their files in Storage**: remove those in **Storage** (their folder in `avatars` and `profile-covers`, and their chat files). This is permanent. |
| **Danger to a person, or child abuse material** | Contact the emergency services or the right authority first. Keep the report; do not forward the material itself. Take legal advice about what you are required to report where you live. |

```sql
-- After you have dealt with a report: mark it. Replace the id with the report's id (from the queue).
update public.user_reports set status = 'reviewed', reviewed_at = now() where id = '00000000-0000-0000-0000-000000000000';
update public.message_reports set status = 'reviewed', reviewed_at = now() where id = '00000000-0000-0000-0000-000000000000';
update public.room_reports set status = 'reviewed' where id = '00000000-0000-0000-0000-000000000000';
```

Use `dismissed` instead of `reviewed` when nothing was wrong. A person who reported something can report the same thing again once the earlier report is no longer `open`.

Tell the reporter what happened only if you can do it without exposing the person reported; there is no way to reply from inside SONORA. Never tell the person reported who reported them.

## 5. When someone writes to you

| Request | What to do |
| --- | --- |
| **"Delete my account" / "send me my data"** | They can do both themselves in Settings, Account. If they cannot sign in, **do not act on an email alone**: you cannot be sure it is them. Ask them to use "Forgot your password" first. |
| **Copyright notice** | The steps are on the Copyright page. Find the room, profile or message; if the notice is valid, remove it (section 4) and tell the person who shared it. Songs on YouTube and Spotify are not hosted by SONORA: point the sender at those services. |
| **A request from the police or a court** | Do not answer from an email. Take legal advice; the Privacy Policy says SONORA complies with the law. |
| **A security report** | Thank them, fix it, do not blame them. |

## 6. Keeping reports only as long as needed

The Privacy Policy draft says resolved reports are kept for 12 months (`reportRetentionMonths` in `src/config/legal.ts`). Run this monthly (it deletes: read the count first).

```sql
-- How many resolved reports are older than 12 months?
select (select count(*) from public.user_reports where status <> 'open' and coalesce(reviewed_at, created_at) < now() - interval '12 months') as people,
       (select count(*) from public.message_reports where status <> 'open' and coalesce(reviewed_at, created_at) < now() - interval '12 months') as messages,
       (select count(*) from public.room_reports where status <> 'open' and created_at < now() - interval '12 months') as rooms;
```

```sql
-- Delete them. Only after reading the counts above.
delete from public.user_reports where status <> 'open' and coalesce(reviewed_at, created_at) < now() - interval '12 months';
delete from public.message_reports where status <> 'open' and coalesce(reviewed_at, created_at) < now() - interval '12 months';
delete from public.room_reports where status <> 'open' and created_at < now() - interval '12 months';
```

## 7. Files left behind

Storage cannot be emptied from SQL, so some files can outlive what pointed at them:

- When someone **deletes their account**, the app removes their own pictures and chat files and every file in the rooms they host first. It **cannot** remove files **other people** put in a direct conversation with them (the conversation is deleted for both, but only the uploader may delete a chat file). Those files are in a private folder nobody can open any more.
- When **you** delete an account in the dashboard, none of that cleanup runs.

Find chat files that no message points at any more (read-only):

```sql
select o.name, o.created_at
  from storage.objects o
 where o.bucket_id = 'chat-media'
   and not exists (select 1 from public.message_attachments a where a.storage_path = o.name)
 order by o.created_at;
```

Then delete them in the dashboard, **Storage, chat-media** (the paths in `name` are folders `room/...` or `dm/...`). Pictures that belong to nobody: in `avatars` and `profile-covers` the first folder is the person's id; one whose id is not in `public.profiles` is a leftover.

```sql
select o.bucket_id, o.name
  from storage.objects o
 where o.bucket_id in ('avatars', 'profile-covers')
   and not exists (select 1 from public.profiles p where p.id::text = (storage.foldername(o.name))[1])
 order by o.bucket_id, o.name;
```

## 8. What this routine does not give you

No notification when a report arrives, no admin screen, no automatic action, no appeal form (an appeal is an email, see the Terms), and no one but you reading. If SONORA grows past what one person can read in two minutes a day, that is the moment to add a second moderator and an admin page. Both need a decision, and I would not add them before there is a reason.
