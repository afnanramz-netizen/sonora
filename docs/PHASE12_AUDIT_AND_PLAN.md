# SONORA Phase 12: launch audit and plan (Step 1 of your Phase 12 brief)

**Update 2026-12-15:** you answered "use recommendations" for all ten decisions in section 10 and asked me to start 12A. **12A was approved the same day** ([PHASE12A_FOUNDATIONS.md](PHASE12A_FOUNDATIONS.md)). **12B was approved the same day** ([PHASE12B_TRUST.md](PHASE12B_TRUST.md)). **On 2026-12-16 you chose D for 12C (no test project for now). 12D was approved** ([PHASE12D_PERFORMANCE_COMPATIBILITY.md](PHASE12D_PERFORMANCE_COMPATIBILITY.md)). **12E was approved** ([PHASE12E_LANDING.md](PHASE12E_LANDING.md)). **12F (the launch pack and the approval gate) is written and waiting for your decision:** [PHASE12F_LAUNCH_PACK.md](PHASE12F_LAUNCH_PACK.md), [DEPLOYMENT_APPROVAL.md](DEPLOYMENT_APPROVAL.md). **12C is partly built and its live parts are unproven** (the Free plan limit, see [PHASE12C_TEST_SETUP.md](PHASE12C_TEST_SETUP.md)). Decisions 1, 2, 3, 5, 6, 8 and 10 still need actions from you (listed there, section 6).

**Status:** audit done 2026-12-15. **I changed no code, no setting, no data and no migration, and I pushed nothing.** I read the repository, your Supabase, Vercel and GitHub dashboards (read-only, in your signed-in browser) and the live site, and I searched the web for the terms of the services SONORA depends on. Where I could not check something, it says so. This document ends with **ten decisions only you can make** (section 7). The part of your brief after "10." in Step 13 was cut off when you pasted it ("10. Estimated ongoing"); I read it as **ongoing costs** and covered that in section 9.

## 1. The short version

SONORA is **already public by its address** (`https://sonora-qyc5.vercel.app`, hidden from search engines) and your friends can use it. Phase 12 is about making it fit to be **officially launched**: its own domain, trust pages, a clean separation of environments, a deploy pipeline, and an honest final test. My verdict from Phase 11 stands (a demo with friends: yes; a closed beta: not yet; an open launch: no), and this audit adds six things that were not in the Phase 11 audit:

1. **The site and its database are on opposite sides of the world, and I measured the cost.** Your functions run in **Washington, D.C.** (Vercel region `iad1`) and your database is in **Seoul** (Supabase "Northeast Asia"). A plain page answers in about 0.13 s; the readiness check (two requests to Seoul) takes **about 1.0 s** per uncached call (five calls spaced past its cache: 2.0 s with a cold start, then 1.4, 1.1, 1.1 and 1.0 s). Every signed-in page makes several such calls in a row. **Moving the functions to Seoul (`icn1`) is a one-setting change that you make in Vercel** and it is likely the biggest speed-up available (section 4, H-3).
2. **There is no privacy policy, no terms, no way to delete an account, and no support contact.** The Settings page says "Delete account · coming soon". YouTube's rules make a privacy policy mandatory for any app that uses its API (section 4, C-2).
3. **Production and development are the same Supabase project.** Your local copy, my tests against your project and your friends' real accounts all share one database and one set of keys. Phase 12 asks for separate environments; that needs a **second Supabase project** (the same one that Step 11E and the multi-account testing of Step 7 need).
4. **Invented sample content is still on screen**: Home ("Friends online", "Trending music" with play counts), the sample rooms, the sample library, the landing page's featured rooms, and a footer that says "no music or voice is streamed" (no longer true). Your brief forbids fabricated numbers and statistics; the content is labelled "demo", but it must go or be replaced by real data before launch (section 4, H-6).
5. **The music providers' own rules limit a public launch.** YouTube's default allowance is about **100 searches a day for the whole app** and raising it needs a compliance audit; **Spotify's quota-modes page now says a development-mode app can have 5 users** (it was 25; sources disagree, section 4, H-5); Vercel's free plan is **for non-commercial personal use only**.
6. **Nothing checks code before it goes live.** Every push to `main` is published automatically, there is no GitHub check and no branch protection, and **two-step sign-in is not switched on for your Vercel account** (the dashboard asks you to).

## 2. What I read

| Source | How | What for |
| --- | --- | --- |
| The repository (`~/Documents/SONORA`) | Read | structure, scripts, pages, metadata, legal and deletion features, landing page, sample data |
| Supabase dashboard (Auth, Realtime, Storage, Backups, General) | Read-only, your browser | email sender, rate limits, Realtime options, buckets, backups, region |
| Vercel dashboard (project, environment variables, Git, domains, Deployment Protection, Functions) | Read-only, your browser. Variable **values were never opened**; I read names only | production setup |
| GitHub (branch rules, Actions) | Read-only, your browser | pipeline |
| The live site | `curl` | headers, metadata, routes, timings |
| The web | search | Spotify, YouTube, Vercel and Supabase terms and plans |

## 3. Phase 11 findings: where they stand today

Read again on 2026-12-15; nothing has changed since the Phase 11 verdict ([PRODUCTION_READINESS.md](PRODUCTION_READINESS.md)).

| Phase 11 item | Status today (checked) |
| --- | --- |
| C1 no backups | **Still open.** Backups page: "Free Plan does not include project backups." |
| H1 emails 2 an hour | **Still open.** "Enable custom SMTP" is off; rate limit shows 2 emails/h. |
| M4 Realtime public access | **Still on.** |
| M3 cookie encryption | **Not switched on:** `SONORA_COOKIE_SECRET` is not among Vercel's variables. |
| TURN relay | **Not set:** no `VOICE_TURN_*` among Vercel's variables. |
| GIF search | **Not set:** no `GIPHY_API_KEY`; the GIF tab says "not set up" on the live site. |
| H5 capacity | **Still unmeasured** (Step 11E not done). |
| Everything fixed in 11A to 11F | Still live and healthy (`/api/health/ready` says ready; 2,955 tests and 86 browser tests pass on the last commit). |

## 4. Outstanding issues, classified

**How I classify:** **Critical** = must be fixed before an official launch, or you accept the risk in writing. **High** = should be fixed before launch. **Medium** = fix soon after, or as part of launch work. **Low** = tidy-ups. **I found no known security vulnerability in the code that I would call critical** (the attack tests from Phase 11 still pass). The two criticals below are about **losing data** and **legal and trust basics**. Per your brief I would **not** continue to a public deployment while a critical one is open unless you accept it.

### Critical

| ID | Issue | Evidence | What Phase 12 does | Holder |
| --- | --- | --- | --- | --- |
| **C-1** | **No backups of anyone's data** (carry-over C1) | Dashboard, Database, Backups | The recovery plan exists ([BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md)); **the first real export and a restore rehearsal on the test project** (needs the second project). | **You** (Pro plan, or the weekly export) |
| **C-2** | **No privacy policy, terms, community guidelines, copyright information or support contact; no way to delete an account or export your data** | `/privacy` and `/terms` answer 404; Settings: "Delete account · coming soon"; no contact address anywhere in the app. **YouTube's developer policies require a privacy policy for any app using its API** (and a link to Google's privacy policy and a notice that YouTube services are used). | Step 10: the draft pages (marked "draft, needs review"), the account-deletion workflow, a data export, reporting (Step 10 below). | **You** (operator name, contact address, jurisdiction, review) |

### High

| ID | Issue | Evidence | What Phase 12 does | Holder |
| --- | --- | --- | --- | --- |
| H-1 | **Sign-up and reset emails: 2 an hour** (carry-over H1) | Custom SMTP off | Documented exactly; the setup steps for the provider you pick. | **You** |
| H-2 | **Production and development share one Supabase project and one set of keys** | `.env.local` and Vercel use the same project; it holds your friends' real accounts | Production = the existing project, **development and test = a new project**, previews use the test project's keys or none. (Previews currently get **no** Supabase variables at all: all six variables are **Production-only**, so a preview cannot touch production. Good and kept.) | **You** (create the project) |
| H-3 | **Functions in Washington, database in Seoul** | Vercel Functions: `iad1`; Supabase: Northeast Asia (Seoul); measured readiness about 1.0 s (up to 2.0 s cold) against 0.13 s for a route with no database | Recommend `icn1` (Seoul); re-measure after. Free plan allows one region. | **You** (one setting, then redeploy) |
| H-4 | **Capacity never measured; no multi-account end-to-end test** (carry-over H5) | Step 11E not done | Step 7 and 11E together, on the **test** project, with real automated browsers acting as several accounts (fake microphone and screen). I will **not** create accounts on production. | **You** (second project) |
| H-5 | **Provider limits for a public launch** | YouTube: about 100 searches a day for the whole app; more needs a compliance audit. Spotify: the official quota-modes page says **up to 5 users** in development mode (a 2021 post said 25; a Feb 2026 news report says 5 and Premium only; **I could not confirm the current figure**; check your Spotify dashboard). Extended access needs Spotify's review of a partner application. | Document it plainly in the copyright and music-licensing page; keep YouTube as the main public source and Spotify as "for approved testers" until Spotify approves more; apply for a YouTube quota extension if you want it. | **You** (dashboards, applications) |
| H-6 | **Sample content and untrue copy still on screen** | 17 files use invented data (`src/lib/mock-data`); footer: "no music or voice is streamed"; Settings: "demo player... no sound plays in this preview"; top bar badge "Sample rooms are demo content" | Replace with real data or honest empty states; rewrite the footer, the status page and the settings copy; remove "Dashboard preview" and the "design preview" badge. | Me |
| H-7 | **Nothing checks code before it goes live** | No `.github` folder; no branch protection or rulesets on `main`; a push to `main` publishes | A GitHub workflow (types, lint, tests, build, browser tests) on every push and pull request; protect `main`; releases tagged. | Me (workflow) and **you** (turn protection on) |
| H-8 | **Account security: two-step sign-in off on Vercel** (GitHub and Supabase not checked) | Vercel dashboard banner "Enable 2FA" | Documented as a launch step. Whoever gets into Vercel or Supabase owns the site. | **You** |
| H-9 | **Realtime "public access to channels" still on** (carry-over M4) | Realtime Settings | You switch it off after a test (the test project proves live updates still work with it off). | **You** |
| H-10 | **No TURN relay** | No `VOICE_TURN_*` in Vercel | Recommend a provider; document. Voice and screen sharing on strict networks stays "may not connect" until it exists. | **You** |
| H-11 | **Reporting covers rooms only; no way to report a person or a message; no one assigned to read reports** | Only `report_room` exists; Settings has "Blocked people" | Reports for people and messages; blocking stays; a written moderation routine (who reads, how fast) and a simple way for you to read them. | Me (build) and **you** (routine) |

### Medium

| ID | Issue | Evidence | What Phase 12 does |
| --- | --- | --- | --- |
| M-1 | No search and sharing basics: no `robots.txt`, `sitemap.xml`, social-sharing image or tags, canonical address, `favicon.ico`, Apple icon or web manifest; the site says `noindex` | `curl`: all 404 except `/icon.svg` | Build them all with Next.js's own features (no dependency); flip `noindex` only when you approve the launch. |
| M-2 | A missing production setting degrades **quietly** | A missing `NEXT_PUBLIC_APP_URL` falls back to `http://localhost:3000` (wrong canonical and sharing links); missing Supabase variables show "not set up" | A production-only check that **stops the build with a clear message** if a required setting is missing. |
| M-3 | Cookie encryption off; GIF search off | Vercel variables | Documented; the two settings are yours. |
| M-4 | Content-Security-Policy is report-only (carry-over M1) | Header | Read real reports from the live logs, then enforce. Needs you to paste `csp_violation` lines (or I read them with your OK). |
| M-5 | No bot protection (CAPTCHA) on sign-up (carry-over M5) | Supabase Attack Protection | A decision (section 7); needs a Turnstile key from you. |
| M-6 | No monitoring service or alerts attached | Integration point exists | Recommend and document one; attach it only on your OK (a new package). |
| M-7 | Vercel **Hobby** is for non-commercial personal use only | Vercel's plan terms | A decision: fine for a portfolio; Pro if SONORA earns anything (ads, subscriptions, a company). |
| M-8 | Performance never measured at the page level (Core Web Vitals) | n/a | Step 8: lab measurements (LCP, CLS, INP, bundle, API times) with automated browsers; honest about lab versus real users. |
| M-9 | Only Chromium is in the browser test suite | Playwright | Step 8: add Firefox and WebKit (a download of about 100 to 150 MB each, with your OK). |

### Low

README still describes Phase 3; footer links to "Dashboard preview"; `Strict-Transport-Security` carries `preload` but the domain is not on the preload list (harmless); no `security.txt`; stale `docs/DEPLOYMENT.md` (written before the site existed).

## 5. Your six pictures, and how I read them

| Picture | What it is | How I would use it |
| --- | --- | --- |
| 1. "CreBiz" coming soon | Black page, enormous heading, a liquid-chrome object, a countdown | The **chrome object and the large type** for the hero (we already have a chrome headphone scene). A countdown is not needed: SONORA is not "coming soon". |
| 2. "Slow Chrome" album page | Stage lights, an enormous chrome wordmark, a small floating mini-player, mono-spaced labels | A **bigger, more cinematic hero wordmark** and a **floating mini-player pill** that shows SONORA's real player (not a fake "now playing"). |
| 3. "Sonique" | A music app: coloured active item in the sidebar, a large now-playing card | A reference for the **product screenshot section** only. I will not redesign the app. |
| 4. "NovaPulse" | Hero with an accent word in the headline, a preview card on the right, a row of featured cards | The **hero layout**: headline with one accent word on the left, a real product card on the right, then a row of real feature cards. |
| 5. Laptop on a table | A dashboard in a laptop frame, chrome faces as artwork | A **device frame for real screenshots** of SONORA. |
| 6. "Shoal" infrastructure | Stat cards, project cards, recent activity, a "running" badge | A look for an **owner-only health page** (decision 8 in the Phase 11 audit, answered "not now"). Only if you want it. |

All of it stays inside **Arctic Glass × Liquid Chrome** (dark Arctic Night, light Arctic Pearl). **Screenshots will come from the test project with test accounts**, never from your real account or your friends, and **no counts, testimonials or statistics will be invented.**

## 6. How your 13 steps map to what will be done

| Your step | What I will build | What needs you | Depends on |
| --- | --- | --- | --- |
| 1 Audit | This document | The decisions below | none |
| 2 Infrastructure | Environment separation (production, test, preview), documentation of limits, region advice, TURN advice, CORS and HTTPS review (HTTPS is already forced: `http` answers 308 to `https`) | Create the test project; change the function region; choose and set up TURN | Second project |
| 3 Domain and brand | Canonical address from the one setting, `robots`, `sitemap`, icons (SVG, PNG, Apple, favicon), web manifest, social-sharing image and tags, `www` and non-`www` rules, the exact DNS records to give your registrar once Vercel shows them | **A domain you choose** (I will not invent one). DNS changes are yours. | Domain; until then everything works on the Vercel address |
| 4 Supabase production | A safe migration plan (next migration is 21), the schema and policy checks (the attack test grows with each migration), the bucket and Realtime checks, the backup procedure (already written) | Supabase settings I cannot change (SMTP, Realtime public access, backups) | Second project to rehearse |
| 5 Environment variables | `.env.example` (exists; refreshed), a **production check that fails the build clearly**, the audit table ([ENVIRONMENT_CHECKLIST.md](ENVIRONMENT_CHECKLIST.md) refreshed) | The values (never shown to me) | none |
| 6 Pipeline | GitHub workflow (types, lint, tests, build, browser tests), preview rules (no production keys), release tags and a changelog, rollback steps (Vercel's Rollback button, or revert) | Turn on branch protection; I will **not** push without your OK | none |
| 7 End-to-end tests | An automated multi-account test suite on the **test project** (registration, friends, rooms, chat, voice and screen with fake devices, permissions, attack tests), a **manual checklist** for real phones, tablets and two real networks, and an honest table of what failed | The test project; a second person and a phone for the manual part | Second project |
| 8 Performance | Lab Core Web Vitals, bundle and API timings, memory over a long session, Firefox and WebKit | Real-device checks | Second project for signed-in pages |
| 9 Monitoring | Setup guide, uptime check, Realtime and WebRTC diagnostics already built in 11D; Sentry integration if you approve | Accounts and keys; Vercel and Supabase alerts | none |
| 10 Legal and trust | Draft Privacy, Terms, Community Guidelines, Cookie, Contact and Copyright/Music-licensing pages (all marked **draft, needs review**), account deletion, data export, reporting for people and messages | Operator identity, contact address, jurisdiction, **a review before publishing**; the deletion rules (decision 4) | Decisions 3 and 4 |
| 11 Landing page | Improve the existing landing (it has hero, how it works, featured rooms, showcase, community, final call) with real screenshots, real FAQ, legal footer | Approval of the look | Test project for screenshots |
| 12 Launch pack | `PRODUCTION_DEPLOYMENT.md`, `LAUNCH_CHECKLIST.md`, `POST_LAUNCH_MONITORING.md`, a release summary | none | Everything above |
| 13 Approval gate | Readiness assessment, outstanding criticals, hosting, domain, variables, Supabase, migration plan, test results, risks, running costs | **Your explicit "deploy"** | Everything above |

## 7. The plan, in the order I recommend

| Step | Contents | Needs |
| --- | --- | --- |
| **12A Foundations** | Environment separation docs, the production check that stops a bad build, GitHub workflow, release tags and changelog, `robots`/`sitemap`/icons/manifest/sharing image and canonical (indexing stays off), stale-copy fixes (footer, status, settings), README | Nothing from you to start |
| **12B Trust** | Draft legal pages and footer links, account deletion (a new migration, 21), data export, reporting for people and messages, moderation routine, support page | Decisions 3, 4 |
| **12C Test project and end-to-end tests** | Migrations on the test project, the multi-account automated suite, voice and screen with fake devices, security tests, the manual checklist | Decision 2 (the test project) |
| **12D Performance and compatibility** | Lab Core Web Vitals, bundles, API and database timings, long-session memory, Firefox and WebKit; the region change measured | The region change (decision 5); Firefox and WebKit download OK |
| **12E Landing page** | The improved landing page with real screenshots from the test project | Decision 7 (the pictures) |
| **12F Launch pack and approval gate** | The four documents and the approval package; **I deploy nothing and flip nothing** | Your word |

The load tests of Step 11E fit into **12C**.

## 8. What I will not do without asking

Create accounts on your production project; change any Supabase, Vercel, GitHub, Spotify or Google setting; touch DNS; install a monitoring, email, CAPTCHA, TURN or any other service or package; push to GitHub (every push to `main` publishes the site); turn indexing on; publish a legal page as final; invent a domain, an address, a name, a statistic or a testimonial; write a rule about music licences that I cannot source.

## 9. Running costs (what I could check, and what I could not)

| Item | What I found | Source |
| --- | --- | --- |
| Vercel **Hobby** | Free; **non-commercial personal use only**; usage limits can pause it | Vercel plan terms |
| Vercel **Pro** | Includes $20 a month of usage credit; **the monthly price was not in what I could read: check vercel.com/pricing** | Vercel docs |
| Supabase **Free** | Today's plan: no backups, 2 auth emails an hour, 200 live connections | Your dashboard |
| Supabase **Pro** | **$25 a month** per organisation plus compute (about $10 per project, with a $10 credit); **daily backups kept 7 days** | Supabase pricing and billing FAQ (third-party reports agree) |
| A second Supabase project (Free) | $0 on the Free plan; **on Pro, each extra project adds compute (about $10)** | Supabase billing FAQ |
| Domain | **Not checked.** A typical `.com` is a yearly fee at a registrar; the price depends on the registrar and the name | n/a |
| Email sender (SMTP) | **Not checked.** Several providers have free tiers; I will verify the one you choose | n/a |
| TURN relay | **Not checked.** Hosted TURN services have free tiers and per-gigabyte prices; I will verify the one you choose | n/a |
| Monitoring | **Not checked.** Sentry and the common uptime monitors have free tiers; I will verify at the gate | n/a |
| YouTube and Spotify | API access has no fee; the limits are in H-5 | Provider policies |

I will put verified numbers (with dates) in the approval gate (Step 13) and will not quote a figure I have not seen.

## 10. Decisions I need from you (answer any, or say "use your recommendations")

1. **Domain.** Do you have one? *(Recommendation: give it to me when you have bought it; until then everything stays on the Vercel address, and I prepare the pages and the exact DNS records for the day.)*
2. **A second Supabase project** (free) named something like "sonora-test" for development, testing and previews, with email confirmation switched off **on that project only**, and its **address and publishable key** given to me (never the secret key). Production stays the existing project. *(Recommendation: yes. It unlocks the end-to-end tests, the load tests, the restore rehearsal and separate environments.)*
3. **Operator facts for the legal pages:** the name (yours or a project name) that "operates" SONORA, the country whose law applies, and a **dedicated support address** (not your personal email; I will not put any address you have not given me). *(Recommendation: create a new address at your domain or a free mailbox just for SONORA; until then the pages carry clearly marked placeholders.)*
4. **What deleting an account does.** Remove: the profile, library, playlists, friends, follows, privacy settings, listening record, feed items, notifications, uploaded files. The open question is **messages you wrote in other people's rooms and conversations**: (a) **delete them**, or (b) **keep them with your name replaced by "Deleted user"**. And **rooms you host**: (a) delete, or (b) close and keep for members. *(Recommendation: delete your own messages and files (privacy first), and **close and delete** rooms you host, after a clear confirmation that names what will go. No grace period.)*
5. **Vercel function region.** Change to **Seoul (`icn1`)**, next to your database? *(Recommendation: yes. A one-setting change by you, then a redeploy, then I measure again.)*
6. **Monitoring service.** Attach **Sentry's free tier** (an account of yours and one new package) and a free uptime monitor on `/api/health/ready`? *(Recommendation: yes, at launch, not before. I can wire the integration point and leave it off until you create the account.)*
7. **The six pictures.** Is my reading in section 5 right (1 to 5 for the landing page; 6 only if you want an owner health page)? *(Recommendation: as I read them; skip the health page.)*
8. **TURN relay.** Pick a provider (I will verify prices when you choose), or accept "voice may not connect on strict networks" at launch? *(Recommendation: set one up before inviting more than a handful of people; I will write the three settings you need.)*
9. **Vercel plan.** Will SONORA ever earn money (ads, subscriptions, a company behind it)? *(Recommendation: if no, stay on Hobby; if yes or maybe, plan Pro before the official launch.)*
10. **Pipeline and protection.** OK for me to add a GitHub workflow file (it runs on every push and pull request; I still push nothing without your word), and will you turn on branch protection and two-step sign-in on Vercel, GitHub and Supabase? *(Recommendation: yes to all four.)*

## 11. Sources for the provider facts above

- Spotify: [Quota modes](https://developer.spotify.com/documentation/web-api/concepts/quota-modes), [the 2021 announcement (25 users)](https://developer.spotify.com/blog/2021-05-27-improving-the-developer-and-user-experience-for-third-party-apps), [TechCrunch, Feb 2026 (5 users, Premium)](https://techcrunch.com/2026/02/06/spotify-changes-developer-mode-api-to-require-premium-accounts-limits-test-users/), [Web API quota updates, July 2026](https://developer.spotify.com/blog/2026-07-23-web-api-quota-updates). The official pages and the news report **disagree**; check your own Spotify dashboard.
- YouTube: [Developer Policies](https://developers.google.com/youtube/terms/developer-policies), [Complying with the policies](https://developers.google.com/youtube/terms/developer-policies-guide), [Quota and compliance audits](https://developers.google.com/youtube/data/guides/quota_and_compliance_audits).
- Vercel: [Hobby plan](https://vercel.com/docs/plans/hobby), [fair use](https://vercel.com/docs/limits/fair-use-guidelines).
- Supabase: [Pricing](https://supabase.com/pricing), [billing FAQ](https://supabase.com/docs/guides/platform/billing-faq).
