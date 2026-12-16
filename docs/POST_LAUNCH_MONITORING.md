# SONORA: after launch, what to watch

Written 2026-12-16 (Phase 12F). **Nothing here is running yet.** There is no uptime monitor, no alert and no error-reporting service attached; SONORA writes useful log lines and has a health check, and a person has to look. This page says what to look at, how often, what "bad" looks like, and what to do. It is built for **one person running the whole thing**, so the daily routine is ten minutes.

## 1. The routine

| When | What | Where | Time |
| --- | --- | --- | --- |
| **Every day** | 1. The uptime monitor is green. 2. The Vercel log has no new `server_error`, `readiness_failed` or `client_error` pattern. 3. **The reports queue** ([MODERATION.md](MODERATION.md) section 3): open reports are read, and the dangerous ones (a child, a threat, something illegal) acted on the same day. | the monitor's page or email; Vercel, Logs; Supabase, SQL Editor | 10 min |
| **Twice in the first week (days 2 and 7), then weekly** | Usage against the plan's limits (section 4); the first backup exists (day 3) | Supabase, Settings, Usage and Database, Backups; Google Cloud (YouTube quota) | 10 min |
| **Weekly** | Security and performance advisors: no new warning; sign-ups look like people (not hundreds from one pattern); a look at "Build status" being still true | Supabase, Database, Advisors; Authentication, Users | 10 min |
| **Monthly** | Delete resolved reports older than the retention period and look for orphaned files ([MODERATION.md](MODERATION.md) sections 6 and 7); `npm audit`; check costs ([DEPLOYMENT_APPROVAL.md](DEPLOYMENT_APPROVAL.md) section 10); update the Privacy Policy if you added a service | | 30 min |
| **Every three months** | **Rehearse a restore** on the test project ([BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) section 7); rotate anything you shared; read the Terms of YouTube, Spotify and GIPHY for changes | | 1 hour |

## 2. Setting up the uptime monitor (B09)

SONORA has two health addresses: `/api/health` ("the site is running", no database) and **`/api/health/ready`** ("the database and the sign-in service answer": `{"status":"ready"}` or `{"status":"degraded"}`; a degraded answer is also a 503). **Point the monitor at `/api/health/ready`**: it is the one that tells you when people cannot really use the site.

1. Make a free account at UptimeRobot (its free plan: **50 monitors, checks every 5 minutes**, checked 2026-12-16), or any monitor you prefer. I have not set it up and I will not.
2. New monitor: type "HTTP(s)", address `https://<your address>/api/health/ready`, interval 5 minutes. For a keyword check, ask for the word `ready` in the answer.
3. Alert contact: an email you read on your phone, or a push app. **A monitor nobody hears is the same as none.**
4. A second monitor on `/` (the page itself) is optional.
5. Test it once: pause the Supabase project for a minute on the **test** project, or point a throwaway monitor at an address that does not exist, and see that the alert reaches you.

What an alert means: **down** (the site does not answer): Vercel problem or a bad deploy, roll back (PRODUCTION_DEPLOYMENT.md section 8). **Degraded** (503 with "degraded"): the Vercel log line `readiness_failed` carries `database_down` and `auth_down` as true or false: usually Supabase is paused, overloaded or having an incident (status.supabase.com).

## 3. The log lines SONORA writes (Vercel, project, Logs; search for the event name)

Every line is one line of JSON with a time, a level and an `event`; **none holds a password, a message, a token or an email address** (a redaction layer and its tests see to that).

| Event | Level | Means | What to do |
| --- | --- | --- | --- |
| `readiness_failed` | error | the readiness check found the database or sign-in down (`database_down`, `auth_down`) | Supabase dashboard and status page; see section 2 |
| `server_error` | error | an unexpected failure on the server (with a short code and a digest) | if it repeats, open the log line, note the code, tell me |
| `client_error` | error | a page broke in somebody's browser (the page name and a short message) | a **burst** from one page means a bad deploy: roll back |
| `csp_violation` | warn | the browser-security policy would have blocked something (the rule, the blocked address, the page); **only reported, nothing is blocked yet** | section 5 |
| `auth_email_failed` | warn | a sign-up confirmation or password-reset email could not be sent (with Supabase's code) | the email sender (B02): over the hourly limit, a wrong key, a provider outage |
| `account_deleted` | info | a person deleted their account (no id, no name) | nothing; a sudden run of them is worth a look |
| `account_delete_stopped` | warn | a deletion stopped (`step`: `files` or `database`) | the person is told; if repeated, tell me |
| `account_export_failed` | warn | a data download failed | |

Also: **Supabase, Logs** (Auth, Postgres, Realtime, Storage) shows what happened on the database side; **Supabase, Reports** shows API and auth traffic.

## 4. Limits to watch

Figures marked **(memory)** are what I recall of the plans and **I did not re-read them in Phase 12: confirm in the dashboard** (Settings, Usage).

| What | The limit | Where to look | When to act |
| --- | --- | --- | --- |
| Supabase live connections and events (Free) | **200 connections, 100 events a second** (seen in your dashboard 2026-12-15) | Realtime, Settings; Reports | a room stalling or chat delays; plan change |
| Supabase database size, file storage, egress, monthly active people | Free plan (memory): 500 MB database, 1 GB files, 5 GB egress, 50,000 active people a month | Settings, Usage | at 70 percent |
| Supabase email sending | 2 an hour built in (and only to your team); after your own sender, set in Authentication, Rate Limits | Authentication, Rate Limits | any `auth_email_failed` |
| Resend (if used) | Free: **3,000 a month and at most 100 a day** (2026-12-16) | its dashboard | 70 a day |
| **YouTube Data API** | **10,000 units a day by default, about 100 searches for the whole app**; it then says so until the next day; more needs a compliance audit by Google | Google Cloud console, APIs and services, YouTube Data API v3, Quotas | people reporting "search is switched off"; plan the extension request **before** it hurts |
| **Spotify** | development mode: a small, listed group only (**check the number in the dashboard**); wider access needs Spotify's approval | Spotify developer dashboard | when anyone beyond the list asks |
| GIPHY | a beta key allows about 100 searches an hour for the whole app | the GIPHY dashboard | ask for a production key |
| Vercel Hobby | 1,000,000 function calls, 4 hours of active compute, 100 GB transfer a month (2026-12-16) | Vercel, Usage | at 70 percent, or if SONORA earns anything: Pro |
| Free Supabase project **pauses after a period without use** | memory: a week | the dashboard | irrelevant once people use it daily |

## 5. Enforcing the browser-security policy (R13)

SONORA sends a Content-Security-Policy in **report-only** mode: the browser tells the server what it would block, and blocks nothing. To **enforce** it after a clean week:

1. Search the Vercel log for `csp_violation`. For every distinct blocked address and rule, decide: legitimate (add it to the policy in `src/lib/security/csp.ts`) or unexpected (look at why a page is loading it).
2. When seven days pass with no legitimate violation, ask me to change the header name in `next.config.ts` from `Content-Security-Policy-Report-Only` to `Content-Security-Policy` (and the one test that pins the old name). Merge, deploy, and **watch the client errors for an hour**.
3. If something breaks: set it back to report-only (one line) and redeploy, or promote the previous deployment.
4. A known limit: scripts still allow inline code (nonces would stop SONORA's cached pages working), so the policy is a net, not a wall.

## 6. When something goes wrong

| Severity | Looks like | First 15 minutes |
| --- | --- | --- |
| **1: down or data at risk** | the site does not answer; people lose data; a deletion goes wrong; a leak | **Stop changing things.** Roll the site back if a deploy caused it (PRODUCTION_DEPLOYMENT.md section 8). If data is wrong or missing, do not run anything: read BACKUP_AND_RECOVERY.md section 4. Tell users plainly (below) |
| **2: a feature is broken** | voice, sign-up, search or chat fails for many | Find the log line (section 3), the matching dashboard, the status page of the provider. Roll back if it began with a deploy. Post a note |
| **3: a few people affected** | one person's account or a single room | Handle from the email or the report; nothing public |
| **Safety report** | a child, a threat, something illegal | [MODERATION.md](MODERATION.md) section 4, before anything else |

**A note to users** (put it on the status page or wherever you announced SONORA): *what happened in one sentence, what is affected, what you are doing, when you will say more.* No blame, no guessing.

**If personal data may have been exposed** (a key leaked, a bug let someone read what they should not): 1. close the hole (roll back, rotate the key in the dashboard where it lives: Supabase publishable key does not protect data by itself, **Row Level Security** does; a secret key should not exist); 2. **write down what you know, with times, and keep the logs**; 3. find out whose data and what kind; 4. **take legal advice about notifying the people affected and the authority in your country**: the Privacy Policy promises that SONORA "will tell the people affected and the authorities as the law requires", and the legal pages are drafts with your country still blank; 5. tell the people affected, plainly.

## 7. Telling me what you saw

Paste log lines or describe what you saw (no passwords, no keys, never a database connection string). I read them with you; I cannot see your dashboards or logs myself.
