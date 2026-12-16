# SONORA: launch checklist

Written 2026-12-16 (Phase 12F). **Every box is unticked, because nothing on the blockers list has been done and confirmed on the live site.** Tick a box yourself (`- [x]`) when the thing is **true and you have seen it**. `npm run launch:check` reads this file, counts the ticked blockers, and **tells you when a box is ticked but the code says otherwise** (the lines that end in an `auto:` note are the ones it can check).

Legend: **Blockers (B)** stop an open public launch. **Recommended (R)** should be done or consciously skipped. **On the day (D)** are the steps of the launch itself, in order. **First week (W)** is the watching afterwards. Who: **You** = a dashboard or a decision only you can make; **Me** = a code or document change I make when you say so; **Both**.

The deploy itself is described in [PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md), the numbers and the decision in [DEPLOYMENT_APPROVAL.md](DEPLOYMENT_APPROVAL.md), the watching in [POST_LAUNCH_MONITORING.md](POST_LAUNCH_MONITORING.md).

## Blockers

- [ ] **B01** Backups exist, and **a restore was rehearsed once** (you: upgrade the database plan, or the weekly export; then [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) section 7). Today the Free plan has **no backups**.
- [ ] **B02** SONORA sends its own sign-up and password emails (you: a sender such as Resend or Brevo in Supabase, Authentication, SMTP), and a confirmation reaches a Gmail **and** an Outlook inbox, not spam. **Supabase's built-in sender only delivers to your own team members**, so without this new people cannot confirm an account at all.
- [ ] **B03** The legal facts are filled in: who operates SONORA, the country, a support address made for SONORA, the minimum age (me, on the facts you give; [src/config/legal.ts](../src/config/legal.ts)). <!-- auto:legal -->
- [ ] **B04** A person qualified for your country has read the six legal pages and you have set `review: "reviewed"`. <!-- auto:legal-reviewed -->
- [ ] **B05** **Migration 21** is run on production and read back (the two report tables and five functions exist), after a fresh export ([MIGRATION_ROLLBACK.md](MIGRATION_ROLLBACK.md); the rollback script is ready).
- [ ] **B06** Two real accounts have tried, on the **live** site: Download my data, Delete account (including that the other person's direct conversation is gone and the files were removed), Report a person, Report a message. Then `accountTrustVerified` is set to `true` in [src/config/launch.ts](../src/config/launch.ts). <!-- auto:flag -->
- [ ] **B07** The manual checklist sections A to D ([MANUAL_TEST_CHECKLIST.md](MANUAL_TEST_CHECKLIST.md)) were done with two people on two devices **including voice and screen sharing across two different networks**, and a phone. Nothing signed-in has been proven in a browser except your own account.
- [ ] **B08** Capacity: either the load tests were run on a **test project**, or the launch is deliberately small (invitation only, a stated cap) and **no page claims a capacity**. Today no load test has ever been run.
- [ ] **B09** Somebody is told when the site is down: an uptime monitor on `/api/health/ready` with an alert to a phone or an email you read ([POST_LAUNCH_MONITORING.md](POST_LAUNCH_MONITORING.md) section 2).
- [ ] **B10** A named person looks at the reports queue every day and knows how ([MODERATION.md](MODERATION.md)). A new report on a person or a message notifies **nobody**.
- [ ] **B11** Voice and screen sharing: either a TURN relay is set up (three settings in Vercel), or you accept that on strict networks they will not connect (the landing page already says so).
- [ ] **B12** The provider limits are known and acceptable: Spotify's access mode and number of allowed users (**read in the Spotify dashboard, I could not confirm it**), YouTube's daily search quota (about 100 searches for the whole app), GIPHY's beta key. The Privacy Policy and Copyright pages carry the notices YouTube requires (done).
- [ ] **B13** Two-step sign-in is on for GitHub, Vercel and Supabase, and branch protection on `main` requires the "Checks and browser tests" check ([RELEASING.md](RELEASING.md) section 4). The GitHub checks have **never run on GitHub**: one pull request must show them green first.
- [ ] **B14** In Vercel, Production: `NEXT_PUBLIC_APP_URL` is exactly the site's address (no slash at the end), and the production build passes its own environment check (read the build log; the check **stops the deploy on purpose** if a setting is wrong, the old site stays up).
- [ ] **B15** The release is cut: version final, `CHANGELOG.md` dated, everything committed on `main`, the commit tagged ([RELEASING.md](RELEASING.md) section 3). <!-- auto:version -->
- [ ] **B16** The work of Phases 12A to 12F is committed and the checks are green **on GitHub** (not only on this computer). <!-- auto:git-clean -->
- [ ] **B17** **You said "deploy".** ([DEPLOYMENT_APPROVAL.md](DEPLOYMENT_APPROVAL.md) section 11.)

## Recommended

- [ ] **R01** Vercel function region set to Seoul (`icn1`) and measured again (`npm run launch:check -- --live <address> --region icn1`).
- [ ] **R02** A decision about sign-up bots (CAPTCHA): Cloudflare Turnstile is free; needs a key from you and a code change from me.
- [ ] **R03** An own domain, with the DNS records Vercel shows you, then the Supabase site address and redirect list, the Spotify redirect address, `NEXT_PUBLIC_APP_URL`, `SPOTIFY_REDIRECT_URI` and `config/environments.json` all changed **in the same sitting** ([PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md) section 6).
- [ ] **R04** Realtime "Allow public access to channels" switched **off** (only after R/B tests show live updates still work).
- [ ] **R05** `SONORA_COOKIE_SECRET` set (64 random hex characters) so the Spotify cookie is sealed.
- [ ] **R06** An error-reporting service (Sentry's free plan is the plan) attached, or a decision to rely on the Vercel logs.
- [ ] **R07** The Vercel plan decision: **Hobby is for non-commercial use only** (Vercel's terms); if SONORA will ever earn anything, Pro.
- [ ] **R08** Lighthouse on a real laptop and a real phone, signed out and signed in ([MANUAL_TEST_CHECKLIST.md](MANUAL_TEST_CHECKLIST.md) 19b to 19d). Nothing signed-in has been measured.
- [ ] **R09** The Home page's remaining sample content (the demo catalogue, `/discover/sample`, `/library/sample`, sample rooms, the demo room) hidden or removed, or left labelled on purpose.
- [ ] **R10** A decision on the sign-in and sign-up pages: still picture only on desktop (saves 270 KB), or keep the 3D.
- [ ] **R11** A "your browser is too old" page (small), or a decision not to.
- [ ] **R12** A screen reader (VoiceOver) pass over sign-in, a room and sending a message. Nobody has done it.
- [ ] **R13** The Content-Security-Policy moved from report-only to enforced, after the reports have been clean for a week ([POST_LAUNCH_MONITORING.md](POST_LAUNCH_MONITORING.md) section 5).
- [ ] **R14** A free GIPHY key in `GIPHY_API_KEY` if you want GIF search (without it the GIF tab says it is not set up).

## On the day

Do them in this order. Stop and read [PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md) section 8 (rollback) at the first thing that looks wrong.

- [ ] **D01** `npm run launch:check` on your computer: no blocker failed.
- [ ] **D02** A fresh export of the database and the files, stored outside the project.
- [ ] **D03** Merge into `main` (a pull request with green checks). Vercel builds; read the build log: the environment check printed "all settings look right" or only warnings you understand.
- [ ] **D04** `npm run launch:check -- --live <address>` while the site is still hidden: the live checks pass (robots hides it, headers present, legal pages open, a visitor to `/dashboard` is sent to sign in).
- [ ] **D05** Do the live tests of B06 now if not yet done, then set the owner's switch and push that one-line change.
- [ ] **D06** In Vercel, Production: add `SONORA_ALLOW_INDEXING` = `true`. **Redeploy** (it is read at build time).
- [ ] **D07** `npm run launch:check -- --live <address> --expect public`: robots lets crawlers in and names the sitemap, pages no longer say noindex, the legal pages show no "draft" and no gap.
- [ ] **D08** Sign up with a fresh email you control, confirm by email, create a room, invite a second person, add a song, send a message. Then delete that test account.
- [ ] **D09** Tell people. Not before D07 and D08.

## First week

- [ ] **W01** Every day: the reports queue ([MODERATION.md](MODERATION.md)), the uptime monitor, the Vercel error log ([POST_LAUNCH_MONITORING.md](POST_LAUNCH_MONITORING.md) section 3).
- [ ] **W02** Day 2 and day 7: Supabase dashboard usage (database size, storage, egress, monthly active people) against the plan's limits.
- [ ] **W03** Day 3: confirm the first backup exists (Pro plan) or take the first weekly export.
- [ ] **W04** Day 7: read the Content-Security-Policy reports; decide whether to enforce (R13).
- [ ] **W05** Day 7: the first cost check against [DEPLOYMENT_APPROVAL.md](DEPLOYMENT_APPROVAL.md) section 10.
- [ ] **W06** Day 7: write down what went wrong and what people asked for; that becomes the next phase.
