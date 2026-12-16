# SONORA: the deployment approval package (Step 13)

Written 2026-12-16 (Phase 12F). **This is the page you decide from.** It follows the ten items of your Step 13: **1 readiness assessment, 2 outstanding critical issues, 3 hosting, 4 domain, 5 environment variables, 6 Supabase, 7 migration plan, 8 test results, 9 risks, 10 estimated ongoing costs.** Section 11 is the decision.

**I have deployed nothing, committed nothing, pushed nothing and changed no dashboard setting.** The live site at https://sonora-qyc5.vercel.app still runs the code of Phase 11 (commit `5d24135`). Everything from Phases 12A to 12F exists only on this computer, uncommitted (about 115 files).

Every figure has a date and a source. Prices come from the providers' own pages as the search tool returned them on 2026-12-16, **and a pricing page can change**: check the live page before you pay for anything. A number I could not confirm says so.

## 1. Readiness assessment

| Use | Verdict | Why |
| --- | --- | --- |
| **You and a few friends you invite one or two at a time, as now** | **Yes** | This is what is live. The new code does not make it worse (section 8 explains what is unproven). |
| **A closed beta of tens of people** | **Not yet** | Blockers **B01 (no backups)**, **B02 (sign-up emails)**, **B09 and B10 (nobody is alerted; nobody is told about new reports)** and **B07 (two people on two devices has never been tried by anyone but you)** stand in the way. |
| **An open public launch** | **No** | Everything above, and: the legal pages are unreviewed drafts with four facts missing, account deletion, data download and reporting people and messages have **never run on a live project**, nothing has been load-tested, nothing signed-in has been measured or tried outside your own Chrome, and no domain exists. |

**In one sentence:** the product is far better built, tested and documented than it was at the end of Phase 11 (3,197 automated tests, 190 browser tests in Chromium and 280 more runs in Firefox and WebKit, a cross-user attack test, honest pages), **but "tested by a machine in an embedded database" is not "seen working by two people on the live site", and the gap between those two is exactly the list of blockers.** I will not call it production ready.

## 2. Outstanding critical issues

The audit of Step 1 named two criticals. Where they stand:

| | Issue | Status today | What closes it |
| --- | --- | --- | --- |
| **C-1** | **No backups of anyone's data** | **Open.** The Free plan has no backups. A weekly manual export is documented; a restore has never been rehearsed | B01: a paid database plan (7 days of daily backups, section 10) or a rehearsed weekly export |
| **C-2** | **No privacy policy, terms, deletion, support contact** | **Partly closed, nothing proven.** Six draft pages exist; "Delete account", "Download my data" and "Report" are built and tested in an embedded Postgres; **migration 21 is not run anywhere; none of it has run on Supabase** | B03 to B06: four facts from you, a legal review, migration 21 on the live project, then a live try with two accounts |

High findings that **block a launch** (all in [LAUNCH_CHECKLIST.md](LAUNCH_CHECKLIST.md) as blockers): **H-1** sign-up emails (and **Supabase's built-in sender delivers only to your own team members**: without your own sender new people cannot confirm an account), **H-4** no multi-account test and no load test, **H-10** no voice relay, **H-11** reports nobody is told about, **H-8 / H-7** two-step sign-in off and no branch protection. **H-2** (production and development share a database) and the test project: **you chose D**, so it stays open (and Supabase's Free plan allows only 2 active projects).

### The seventeen blockers at a glance (all unticked; the full text and how to check each is in [LAUNCH_CHECKLIST.md](LAUNCH_CHECKLIST.md))

| | Blocker | Who |
| --- | --- | --- |
| B01 | Backups exist and a restore was rehearsed | you |
| B02 | Own email sender; confirmation reaches Gmail and Outlook | you |
| B03 | Legal facts filled in (operator, country, support address, minimum age) | you give, I write |
| B04 | Legal pages reviewed by a qualified person | you |
| B05 | Migration 21 run on production and read back | you run, I check |
| B06 | Delete, download and report tried live by two accounts; the owner's switch set | both |
| B07 | Manual checklist A to D done by two people on two devices and networks, and a phone | you and a friend |
| B08 | Load tested, or the launch is deliberately small with no capacity claim | both |
| B09 | An uptime monitor that alerts a person | you |
| B10 | A person reads the reports queue daily | you |
| B11 | Voice relay set up, or the limit accepted | you |
| B12 | Provider limits known and acceptable (Spotify, YouTube, GIPHY) | you |
| B13 | Two-step sign-in on GitHub, Vercel, Supabase; branch protection; the GitHub checks green on GitHub | you |
| B14 | `NEXT_PUBLIC_APP_URL` right and the production build passes its check | you |
| B15 | The release is cut (final version, dated changelog, tag) | both |
| B16 | The work is committed and the checks are green on GitHub | both |
| B17 | You said "deploy" | you |

## 3. Hosting

| | Today | Note |
| --- | --- | --- |
| Host | **Vercel**, project `sonora-qyc5`, team "Zebos" | Git connected to the private GitHub repo `main`: **a push to `main` publishes within minutes** |
| Plan | **Hobby** (free) | **Vercel's terms limit Hobby to personal, non-commercial use** (their Terms of Service). Fine while SONORA earns nothing; Pro if it ever might. Hobby allowances (as listed 2026-12-16): 1,000,000 function invocations, 4 hours of active compute and 100 GB of data transfer a month |
| Function region | **Washington, D.C. (`iad1`)**, re-confirmed on 2026-12-16 from the live response header | Your database is in Seoul. **Recommended: Seoul (`icn1`)** ([PHASE12D](PHASE12D_PERFORMANCE_COMPATIBILITY.md) section 4) |
| Protection | Vercel Authentication on previews; the production address is public | |
| HTTPS | Forced (`http` answers 308 to `https`), HSTS on | |
| Caching | Pages brotli-compressed; scripts `immutable` for a year | measured on the live site |
| Two-step sign-in on Vercel | **Off** | B13 |
| Checks before publishing | **None today.** A workflow is written and rehearsed on this computer; it has **never run on GitHub** | B13 |

## 4. Domain

**There is none.** Everything runs on `sonora-qyc5.vercel.app`. I will not invent one and I do not touch DNS. When you choose one: Vercel, Project Settings, Domains shows the exact records for your registrar (**do not copy records from any document**, Vercel's values are per project). Seven things then change in the same sitting, listed in [PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md) section 6 (the build check refuses a half-done change on purpose). **Price (checked 2026-12-16):** Cloudflare Registrar lists `.com` at **about $11.17 a year** at cost for registration and renewal (its registrar pricing page); the checkout price is the authority. Other extensions vary.

## 5. Environment variables (names only; values are never shown to me)

Where they live: Vercel, Project Settings, Environment Variables. Today **all six are Production-only** (seen 2026-12-15), which is right: a preview then has no database.

| Name | Needed | State on 2026-12-15 | Changes at launch |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | **Yes** | set; **I cannot see its value** and the new build check stops the deploy if it is not exactly `https://sonora-qyc5.vercel.app` | changes with a domain (B14) |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | **Yes** | set; the live site's response headers name the project in `config/environments.json` | none |
| `SPOTIFY_CLIENT_ID`, `SPOTIFY_REDIRECT_URI` | For Spotify | set | the redirect changes with a domain, and must match the Spotify dashboard exactly |
| `YOUTUBE_API_KEY` | For YouTube search | set | none |
| `SONORA_COOKIE_SECRET` | Recommended | **not set** (the Spotify cookie is readable text inside an HttpOnly cookie) | **R05** set 64 random hex characters |
| `GIPHY_API_KEY` | Optional | **not set** (GIF tab says "not set up") | R14 |
| `VOICE_TURN_URLS` and `VOICE_TURN_SECRET` or `VOICE_TURN_USERNAME` + `VOICE_TURN_CREDENTIAL` | Strongly recommended | **not set** | **B11** |
| `SONORA_ALLOW_INDEXING` | Launch day only | **new, not set** (the site stays hidden from search) | **D06**: `true`, then redeploy |
| `CHAT_MAX_UPLOAD_MB`, `VOICE_STUN_URLS`, `YOUTUBE_REGION_CODE` | Optional | not set (defaults) | none |
| Removed, must **not** exist: `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `LIVEKIT_*`, `MUSIC_PROVIDER_*` | | the build check refuses the first two in production | |

**The build now checks these before it publishes** and stops with a plain message if one is missing or wrong (ENVIRONMENTS.md). **The first production build after this work is merged is therefore the first real test of that check against Vercel's real values.** If it stops, the old site stays up and the build log says which name is wrong.

## 6. Supabase

| | Today (read from your dashboard on 2026-12-15) | Needed for launch |
| --- | --- | --- |
| Project | One project, `Sonora`, region **Northeast Asia (Seoul)**, Nano compute, **Free plan** | |
| Plan limits | Free: **2 active projects across all your organizations** (you have 2), **no backups**, paused after a period without use | B01 |
| Backups | **None** | Pro: **daily backups kept 7 days** (Supabase's backups page, checked 2026-12-16); point-in-time recovery is a separate add-on, about $100 a month, **not needed** |
| Email sender | Built-in (**2 emails an hour**; **only delivers to your own team's addresses**, so friends outside your team cannot confirm an account unless you added them) | B02 |
| Realtime "Allow public access to channels" | **On** (SONORA only uses private channels) | R04, after a live test |
| Buckets | `avatars`, `profile-covers`, `room-covers` public; `chat-media` private (50 MB) | as is |
| Auth | Confirm email on; no CAPTCHA | R02 |
| Row Level Security, functions, attack tests | the 20 live migrations are attack-tested in an embedded Postgres on every change | migration 21 is the same |
| Live limits on the Free plan | 200 live connections, 100 events a second (seen in the dashboard) | never load-tested (B08) |

## 7. Migration plan

**One migration is pending: 21** (`supabase/migrations/20261215100000_account_trust.sql`: two report tables and five functions; it changes no existing table, function or policy; a rehearsed rollback script exists). The other 20 are live.

1. **Fresh export** first ([BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) section 3).
2. **Run it** in the SQL Editor (say "Copy migration 21"; I never run it). Expect "Success. No rows returned".
3. **Read it back** with the queries in [PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md) section 4 (a test runs the same queries against the real schema); look at the Security Advisor: no new warning.
4. **Then** merge and deploy the code. The code copes either way: before migration 21 the three new features answer "not available yet", never an error page.
5. **Try it live** with two accounts (B06) and only then set the owner's switch.
6. **Rollback** if anything is wrong: `supabase/rollbacks/20261215100000_account_trust.down.sql` (it deletes any person or message reports filed, and **cannot undo an account deletion that already happened**: nothing can except a backup).

**What is not proven about it:** that `delete from auth.users` inside the function works under Supabase's own permissions, that `last_sign_in_at` is updated on every password sign-in (if not, deletion is refused: safe but useless), and the file removal through Storage. All three are only provable on a live project.

## 8. Test results (what is proven and what is not)

**Machine-checked, all passing on 2026-12-16:**

| | Result |
| --- | --- |
| Types, style | clean |
| Unit and database tests | **3,197** in 132 files (every migration is applied in an embedded Postgres; attack tests; rollback rehearsals for migrations 19, 20, 21) |
| Browser tests, signed out | **190** in Chromium (desktop and phone size); **280** more runs in Firefox, WebKit and WebKit at phone size (5 skipped by design); WebKit shows an occasional single timing failure under load |
| Accessibility, sideways overflow, keyboard, reduced motion, headers, protected pages, landing page | inside those |
| Database speed (3,000 generated people) | every hot path within budget; the new account functions 4 to 24 ms |
| Page speed, lab | phone (processor 4 times slower, "slow 4G"): LCP 0.8 to 1.0 s, no shifting, blocked 40 to 130 ms |
| `npm audit` (shipped packages) | 0 vulnerabilities |
| Deliberate breaks of the tests themselves (Phases 12A, 12B, 12C and 12E) | **74 broken on purpose, all caught** in the end (every miss led to a stronger test) |
| Rehearsal of GitHub's checks in a clean copy | passed (never on GitHub) |

**Never proven (said plainly):**

| What | Why |
| --- | --- |
| "Delete account", "Download my data", reporting a person or a message **on a real Supabase** | migration 21 is not run; no test project (choice D) |
| **Two people at once** on any signed-in feature of Phases 10 to 12 (friends, feed, invitations, notifications) | only you have used the live site |
| **Voice and screen sharing between two browsers** were confirmed **once** with a second person on 2026-12-14 and not repeated; **music in step and different networks: never** | the only live two-person tests were by you, once |
| **Any signed-in page's speed**, a long session's memory | no account on a live project |
| Capacity ("how many people") | **no load test has ever been run: no page claims a number** |
| Real phones, a real Safari, Android, a screen reader | none used |
| Email delivery to real inboxes | built-in sender only |
| Restoring a backup | none exists |
| The GitHub workflow on GitHub | never run there |

## 9. Risks

Ranked by how much they would hurt, with what lowers each. "Closes with" refers to blockers on the checklist.

| # | Risk | Likelihood and harm | Closes with |
| --- | --- | --- | --- |
| 1 | **Data loss: no backup** | One bad migration, deletion or Supabase incident loses everyone's accounts for good | B01 |
| 2 | **New people cannot sign up** (built-in email sender) | Certain beyond your team; silent for the person | B02 |
| 3 | **A flaw in account deletion that only shows live** (it is permanent and deletes other people's half of a conversation and every room the person hosts) | Low (two safeguards in the database, 40 tests, three provable unknowns), high harm | B05, B06 |
| 4 | **Legal exposure**: no operator named, drafts unreviewed; YouTube's API terms require a privacy policy; people's data held without a lawful basis stated | Real for any public launch | B03, B04 |
| 5 | **Abuse goes unseen**: no CAPTCHA; a report about a person or message notifies nobody; one moderator | Likely once there are strangers | B10, R02 |
| 6 | **Capacity unknown**: Free-plan ceilings (200 live connections, 100 events a second) documented, never tested | A popular day could stall rooms and chat | B08 (or keep the launch small) |
| 7 | **Provider limits**: YouTube about 100 searches a day for the whole app (more needs a compliance audit); Spotify limits people until it approves the app (the quota page lists a handful of people, **I could not confirm the current number**) | The most visible limits to a new person | B12 |
| 8 | **Voice and screen sharing fail on strict networks** (no relay) | Some offices, schools and mobile carriers | B11 |
| 9 | **A bad first deploy**: the new build check stops it if `NEXT_PUBLIC_APP_URL` differs from `config/environments.json` | Safe: the old site stays up | B14 |
| 10 | **One person runs it all** (support, moderation, deploys, billing) | Slow response to an incident | B09, B10, [POST_LAUNCH_MONITORING.md](POST_LAUNCH_MONITORING.md) |
| 11 | Hobby plan for something public: terms say non-commercial only; Vercel may act | Low while nothing is earned | R07 |
| 12 | Functions in Washington, database in Seoul: signed-in pages wait on cross-ocean database calls | Slow feel (unmeasured) | R01 |
| 13 | Direct conversations are deleted for **both** people when either deletes their account (stated before they confirm) | A surprise to the other person | a design choice you can change before launch |
| 14 | Sample content still in the signed-in app (Home demo catalogue, sample pages), labelled but present | Looks unfinished | R09 |

## 10. Estimated ongoing costs

Each line says where it comes from. **I cannot see your bills; this is list prices on 2026-12-16.** Totals are my arithmetic.

| Item | Price | Source and notes |
| --- | --- | --- |
| **Vercel Hobby** | **$0** | personal, non-commercial use only |
| Vercel Pro (if SONORA may earn) | **$20 a month**, which includes a $20 usage credit | Vercel's pricing page; per seat, uncapped pay-as-you-go beyond the credit |
| **Supabase Free** (today) | **$0** | no backups, 2 active projects across all organizations, pauses after inactivity |
| **Supabase Pro** | **$25 a month per organization**, with a $10 monthly compute credit | Supabase billing docs. **Includes 7 days of daily backups.** A second project (the test project) adds a compute charge of about $10 a month (their example prices a Micro at $10), which the one credit does not cover twice |
| Domain | **about $11 a year** for `.com` at Cloudflare Registrar (about $1 a month) | at-cost list price; checkout is the authority |
| Email sender (needed, B02) | **Resend: free** for 3,000 emails a month, at most 100 a day; **$20 a month** for 50,000 | Resend's pricing page (it also showed a conflicting $35 tier; check). 100 a day means at most about 100 new sign-ups a day on the free tier. Brevo and others are alternatives; I have not priced them |
| Voice relay (TURN, B11) | **about $0.05 per GB** relayed on Cloudflare; a 1,000 GB monthly free allowance is listed but the docs say standalone TURN is billed, **so assume it is charged** | Cloudflare Realtime docs. **My arithmetic:** a relayed screen share at 3 Mbit/s is about 1.35 GB per viewer per hour, so 100 relayed viewer-hours is about 135 GB, about $7; only a minority of connections need the relay |
| Error reporting (R06) | **Sentry Developer: free** (5,000 errors a month, one user); Team **$29 a month** | Sentry pricing page |
| Uptime monitor (B09) | **UptimeRobot: free** (50 monitors, checks every 5 minutes) | its pricing page; paid from about 9 to 10 a month for 1-minute checks |
| CAPTCHA (R02) | **Cloudflare Turnstile: free** | its request limits are described inconsistently; check |
| Legal review (B04) | **not estimated** | a real cost; depends on your country and the lawyer |
| YouTube Data API, GIPHY | **free** at the default limits (YouTube: 10,000 units a day, about 100 searches) | |
| Spotify | **free** for developers; **wider access needs Spotify's approval of the app** | I could not confirm the current user cap |

| Scenario | Per month | Notes |
| --- | ---: | --- |
| **Today** | **$0** | Hobby + Free; no backups; no sender; hidden |
| **Smallest safe launch for friends** (B01, B02, B09 done) | **about $26** | Supabase Pro $25, domain about $1; Hobby, free email, free monitor, free error reports. **No test project, no relay** |
| The same **plus a test project** | **about $35** | one more compute charge |
| **Commercial or growing** | **about $75 plus usage** | add Vercel Pro $20, Sentry Team $29; relay by usage; Resend Pro $20 once you pass 100 sign-ups a day |

## 11. The decision

I am **not** asking you to approve a public launch: sections 1, 2 and 8 say it is not ready. I am asking which of these you choose. **I do nothing until you say.**

| | Choice | What happens |
| --- | --- | --- |
| **A** | **Ship the code, still hidden (recommended first step).** Say "commit" and then "deploy" | I commit 12A to 12F (one commit per phase, or one: your word), you merge through a pull request so the checks run on GitHub, and Vercel publishes. The site stays hidden from search, the three new features say "not available yet" until migration 21, the legal pages are visible as **drafts**. Nothing in section 8's "never proven" list changes. Cost: **$0** |
| **B** | **Prepare for a real launch first.** Say which of B01 to B17 you will do and in what order | I do the code parts (a CAPTCHA, the TURN settings text, hiding sample content, the legal facts when you give them) and I stop at every dashboard |
| **C** | **Pause here.** Nothing is committed | The work stays on this computer |
| **D** | **Something else**, such as changing how deletion treats direct conversations | Tell me |

**Not open to interpretation:** an open public launch needs **B01 to B17 all ticked**, and `npm run launch:check` (and its `--live` form on the day) reading clean. The final "deploy" for **that** is a separate word from you.
