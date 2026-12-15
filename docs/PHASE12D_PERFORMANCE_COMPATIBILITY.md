# SONORA Phase 12D: performance and compatibility

**Status:** measured and tested 2026-12-16, **waiting for your approval. Nothing is committed (12A to 12D are uncommitted together), nothing is pushed or deployed, and I changed no setting in any dashboard.** This is step 12D of [PHASE12_AUDIT_AND_PLAN.md](PHASE12_AUDIT_AND_PLAN.md), done after your choice **D** on 2026-12-16 (no test project for now): **everything below is signed-out, on this computer, or in an embedded database. Nothing signed-in was measured**, because that needs a live project and an account.

## 1. The short version

| Question | Answer | How sure |
| --- | --- | --- |
| Are the public pages fast on a slow phone? | **Yes, in the lab.** On a pretend mid-range phone (processor slowed 4 times, "slow 4G") the biggest thing appears in **0.8 to 1.0 seconds** (the usual "good" limit is 2.5), nothing jumps (shift **0.000**), the page is blocked for **40 to 130 ms** (limit 200). 380 to 410 KB downloaded. | Lab only. A real phone on a real network will differ. |
| Is the home page fast on a normal laptop? | **Partly.** The page itself is fine (blocked 108 ms with the 3D picture switched off). **With the 3D picture, the median blocking is 363 ms (over the 200 ms "good" limit)** and now and then one run in five was far worse (a first run: 4.4 seconds blocked, 3.8 seconds to the biggest paint). | Real graphics chip of this Mac; one computer; cause of the spikes **not isolated**. |
| Do the sign-in pages carry a lot of weight? | **Yes, on desktop: 550 KB of script instead of 280 KB**, because they load the 3D library (270 KB) for a decorative picture. Phones never load it. | Measured. |
| Are signed-in pages heavy? | **340 to 420 KB of script**, the room page the most (about 1.2 MB before compression, Next.js's own figure). Normal for an app with chat, voice, screen sharing and music; **no page was measured signed in**. | Static count from the build, not a measurement. |
| Is the server fast? | The **live site's health check answers in 141 ms; the readiness check in 345 ms** (from this computer). **The functions still run in Washington (`iad1`) and the database in Seoul** (read from the live site's own response header). | Measured on the live site; the effect on signed-in pages is **not measured**. |
| Is the database fast for the new account functions? | **Yes.** Download my data: 4 to 7 ms; deleting an account: 11 to 24 ms for the heaviest generated person; against Supabase's 8,000 ms stop. | Embedded Postgres, one laptop: compare with each other, not with a promise. |
| Does it work in Firefox and Safari's engine? | **Firefox: all 89 signed-out tests pass.** **WebKit (Safari's engine): pass, with an occasional single timing failure under load.** Two of my own tests assumed Chrome's Tab key and Safari's differs (fixed). | Playwright builds on this Mac. **No real Safari, iPhone, iPad or Android phone.** |

I **changed no product code** (no page, no style, no image): nothing measured was bad enough, and clear enough in its cause, to justify touching the design in a step meant to measure. The two things worth changing are design calls for you and for 12E (section 7).

## 2. Page speed in the lab

**How it was measured** (`npm run perf:lab`, [playwright.perf.config.ts](../playwright.perf.config.ts), [tests/perf-lab/vitals.spec.ts](../tests/perf-lab/vitals.spec.ts)): the built app on this computer, in a fresh Chromium for every run, **five runs per page**, median shown (worst in brackets where it matters). It records when something first shows (FCP), when the biggest thing shows (LCP), how much the page moves (CLS), how long it is blocked (the sum of every stretch of work over 50 ms after the first paint: "TBT"), how long the first click takes to answer (a stand-in for INP), and every byte downloaded.

**What it is not:** it is not real visitors (Google's Core Web Vitals come from those), the server is on this computer (no network to cross, so "TTFB" is about 5 ms on desktop and just the pretend 150 ms on the phone), and run to run the numbers move by tens of percent. Treat it as: **a way to find heavy pages and catch regressions.**

### The pretend phone (390 by 844, touch, processor 4 times slower, slow 4G: 1.6 Mbit/s and 150 ms)

| page | first paint ms | biggest paint (LCP) ms, worst | shift | blocked ms (worst) | first click ms | script KB | total KB | requests |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `/` | 1,028 | **1,028** (1,088) | 0.000 | 71 (175) | 152 | 267 | 412 | 33 |
| `/login` | 836 | **836** (840) | 0.000 | 88 (116) | 128 | 282 | 409 | 32 |
| `/signup` | 844 | **844** (864) | 0.000 | 128 (153) | 144 | 268 | 398 | 30 |
| `/status` | 828 | **828** (844) | 0.000 | 51 (68) | 96 | 260 | 382 | 30 |
| `/privacy` | 892 | **892** (896) | 0.000 | 40 (69) | 104 | 259 | 393 | 29 |
| `/cookies` | 856 | **856** (864) | 0.000 | 42 (49) | 96 | 259 | 384 | 29 |

All inside the usual "good" limits (LCP 2.5 s, shift 0.1, blocked 200 ms, click 200 ms). The phone does not load the 3D scene at all (by design). Fonts are 55 KB, styles 19 KB, **there are no pictures to download** on these pages.

### Desktop (1280 by 800), three ways

The 3D scene is drawn on `/`, `/login` and `/signup` on a desktop-class device. A plain headless browser draws 3D **with the processor**, which is not what a laptop does, so there are three rows per page:

| page | with this Mac's real graphics chip | with the processor drawing the 3D (pessimistic) | with 3D switched off |
| --- | --- | --- | --- |
| `/` blocked ms, median (worst) | **363** (4,453) | 5,371 (7,284) | **108** (152) |
| `/` biggest paint ms, median (worst) | 88 (**3,828**) | 144 (168) | 96 (96) |
| `/` first click ms | 176 | 704 | 136 |
| `/login` blocked ms | 25 (30) | 2,812 (2,877) | 0 (0) |
| `/login` first click ms | 80 | 504 | 80 |
| `/signup` blocked ms | 0 (5) | not run | not run |
| `/status` and the legal pages (blocked, click) | **0 and 56 to 72** | 0 and 64 | 0 and 64 |
| script KB `/` and `/login` | **548 and 556** | same | **276 and 282** |

**Reading it:** the text pages are excellent. The sign-in pages are fine with a real graphics chip. **The home page is the one yellow flag**: its 3D hero costs about 250 ms of blocking at the median over the same page without it, and **one run in five was far worse** (a first run in a fresh browser: 4.4 s blocked and 3.8 s to the biggest paint). I could not tell whether that is the graphics chip warming up (shader compilation) in a fresh browser, which a real visitor also has on a first visit, or lab noise. **A computer with no graphics chip would be far worse still (the 5-second column).** I did not change it; see section 7.

**Budgets (so it cannot get quietly worse):** `npm run perf:lab` now **fails** if a phone page goes over LCP 2.5 s, shift 0.1, blocked 300 ms, 350 KB of script or 500 KB in total, or a desktop text page over LCP 1 s, blocked 100 ms or the same sizes. The numbers above are about 40 % of the time budgets and 80 % of the size budgets. The home page on a desktop is **reported, not budgeted**.

## 3. Page weight, every page ([scripts/bundle-report.mjs](../scripts/bundle-report.mjs), `npm run build` first)

It adds up, from the build's own lists, every browser script a page can make a browser download (gzipped, which is close to what is sent) **including code that only loads on demand** (a dialog, the 3D scene). Read it as an **upper bound**.

| group | gzipped script KB | notes |
| --- | ---: | --- |
| Loaded by **every** page | 200 | React, Next.js, the providers; 7 files |
| Public text pages (`/status`, legal pages) | 279 | measured downloaded in the lab: 260 to 280 |
| Sign-in and sign-up | 280 (**+270 on desktop**) | the 3D library is a separate 270 KB file, loaded on desktop only |
| `/` | 292 (**+270 on desktop**) | the same |
| Signed-in pages | 340 to 373 | `/dashboard` 345, `/settings` 352, `/library` 358, `/messages` 373 |
| **`/rooms/[roomId]`** (the room) | **418** | the biggest; about 1.22 MB before compression (Next.js's own `route-bundle-stats.json`) |

Where the 200 KB shared by every page goes was **not analysed in detail**. The sign-in forms also carry the form-checking library (zod). Nothing here was slow enough on the phone profile to justify digging yet.

## 4. The server and the live site (read-only requests to public addresses)

| What | Result |
| --- | --- |
| `/api/health` (no database) | first byte **141 ms** median (115 to 798), 8 requests |
| `/api/health/ready` (asks the database and sign-in service) | **345 ms** median (324 to 2,275: one slow one), 8 requests |
| `/login`, `/status`, `/` | first byte **135 to 160 ms**; whole page 430, 530 and 750 ms (the home page is 360 KB of HTML) |
| Where the functions run | **`iad1`, Washington**, from the live response's `x-vercel-id` (`bom1::iad1::...`). The database is in Seoul. |
| Caching and compression | pages are **brotli**-compressed and served from Vercel's cache (`must-revalidate`); scripts live under `_next/static/immutable/` with `max-age=31536000, immutable` |
| Earlier figure | In Step 1 I measured readiness at about 1.0 s; **today it is 345 ms**. I cannot say why (a warm database connection, the time of day, or my own earlier measure); it is **not** because the region changed. |

**What this does not tell you:** every signed-in page waits for several database calls from Washington to Seoul, each about 190 ms across the Pacific. That, not the page weight, is very probably what a signed-in person feels most. **I could not measure signed-in pages** (no account on a live project, and I will not use yours). The fix is one setting of yours (Vercel, Project Settings, Functions: region **Seoul `icn1`**, then redeploy), and **the check afterwards is simple: `/api/health/ready` should drop well under 345 ms and the `x-vercel-id` should read `...::icn1::...`.** Tell me when you have done it and I will measure again.

## 5. The new account functions, in the embedded database (`npm run perf:db`, 3,000 generated people)

| call | ms | what it is |
| --- | ---: | --- |
| `export_my_data` (typical person; the person who wrote the most) | 6.8; 4.5 | a 66 KB file |
| `my_storage_objects` (typical) | 0.7 | the list of files |
| `delete_my_account`: light person | 16 | the whole function, undone afterwards |
| typical person | 10 | |
| writer of the most messages | 13 | |
| **host of the most rooms** | **24** | the heaviest in the generated data |

Supabase stops a call from the browser after **8,000 ms**; these are a few hundredths of a percent of that. **Budgets** (60 ms for the download, 100 to 150 ms for deletion) now fail `perf:db` if a later change makes them grow with the whole database. **Limits of the evidence:** one connection on one laptop; a real person with years of messages would be bigger; the file removal through Storage (the slower half of deleting an account) is not in these numbers and has never run.

## 6. Compatibility

Summary here, detail in [COMPATIBILITY.md](COMPATIBILITY.md). **Firefox 162:** all 89 signed-out tests pass, every run. **WebKit 27.2** (Safari's engine, Playwright's build): the same tests pass, with an occasional single timing failure under load (about 1 full run in 4; each passes alone). **What it took to get there:** two keyboard tests assumed that Tab reaches every link and button, which is Chrome's behaviour; **Safari's default is different** (Tab visits only text fields; Option+Tab reaches the rest), and an iPhone has no Tab navigation without an external keyboard. The tests now press Option+Tab in WebKit and skip the Tab walk on an iPhone-size WebKit. **That was a test assumption, not an app fault.** The tests also wait for the page to finish starting before pressing keys.

**The promise I would make:** Chrome and Edge 111+, Firefox 128+, Safari 16.4+ (the frameworks' own floors). **I could not test any of those old versions**, and there is **no "your browser is too old" page**. Screen sharing cannot be started from a phone or tablet (it can be watched), and Spotify's web player does not run in phone browsers; both say so on screen. **No real phone, real Safari or real Android was used.**

## 7. Findings and what I would do (none done; your call)

| # | Finding | Why it matters | What I would do |
| --- | --- | --- | --- |
| 1 | **The 3D hero on the home page** costs about 250 ms of blocking on a real graphics chip, occasionally seconds | The first thing a new visitor sees; this is the "official landing page" step | In **12E**: start the scene later (after the page is idle), cheaper materials, and **measure on a real laptop with Lighthouse** before and after. Keep the look. |
| 2 | **The sign-in and sign-up pages download 270 KB of 3D code on desktop** for a decorative picture | Weight on the pages where people want to get in quickly | Offer: **still picture only on those two pages** (the 3D stays on the home page). A design call: it changes how they look on desktop. |
| 3 | **Functions in Washington, database in Seoul** | The biggest lever for every signed-in page | You: set the region to Seoul and redeploy; I re-measure |
| 4 | Every page ships about 200 KB of shared script; the room page 418 KB | Fine on the phone profile today | Later, if real use shows it: look inside the shared 200 KB (the form library on sign-in, the animation library) |
| 5 | No "your browser is too old" page | A visitor on an old browser sees a broken page | Small, optional |

## 8. What I changed, and the numbers

**Added (no product code touched):** `npm run perf:lab` (lab page speed with budgets), `scripts/bundle-report.mjs` (page weight; 3 tests), `npm run e2e:cross` (Firefox and WebKit projects, switched on only by a setting so GitHub's checks are unchanged), five measurements and three budgets in the database speed harness, [COMPATIBILITY.md](COMPATIBILITY.md), and in the browser tests: Option+Tab in WebKit, a wait for the page to finish starting, and a skip of the Tab walk on an iPhone-size WebKit.

| Check | Result |
| --- | --- |
| Types, style | clean |
| Unit and database tests | **3,154 tests in 130 files, all passing** (was 3,151 in 129) |
| Ordinary browser tests (Chromium, desktop and phone) | **178 passing** |
| Cross-browser (Firefox, WebKit, WebKit iPhone-size), 89 tests each | Firefox all; WebKit all except an occasional single timing failure under load; 5 skipped by design |
| Database speed (`perf:db`) with the new budgets | passes |
| Lab speed (`perf:lab`) with the new budgets, phone profile | passes |
| `npm audit` | 0 vulnerabilities |

## 9. Not measured, said plainly

- **Any signed-in page**, in any browser. **Long-session memory** (planned for this step) needs a signed-in room, so it was not done.
- **Real devices and real networks**; Core Web Vitals from real visitors (needs real traffic and, after launch, a measuring service, which you have not chosen).
- **Voice and screen-sharing quality**, music playback and sync, in any browser but yours.
- **The effect of the region change** (not made).
- **Old browser versions** at the floors.

## 10. The decision

Approve 12D, then I start **12E (the landing page)**, where findings 1 and 2 can be dealt with if you want, keeping the Arctic Glass look. Commit and push only on your word.
