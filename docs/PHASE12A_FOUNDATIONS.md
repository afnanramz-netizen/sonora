# SONORA Phase 12A: foundations

**Status:** built and tested 2026-12-15, **waiting for your approval. Nothing is committed, nothing is pushed, nothing is deployed, no dashboard was touched.** This is step 12A of the plan in [PHASE12_AUDIT_AND_PLAN.md](PHASE12_AUDIT_AND_PLAN.md), done with your recommended answers to the ten decisions.

## 1. The short version

| Part | What was done | Result |
| --- | --- | --- |
| **A build that refuses wrong settings** | At the start of every `next build` a check reads the settings and **stops the build with a plain message** if a production build is missing something, points at the wrong address or database, or holds a secret where the public could see it. A **preview build can never use the production database.** Names and reasons only, never values. | Tested by 34 unit tests, by 14 deliberate breaks, and by really running `next build` with bad settings (it exits with an error). |
| **Automatic checks on GitHub** | A workflow that runs types, style, all tests, the build and the browser tests on every pull request and push to `main`, plus a separate dependency audit. It needs **no secrets** and uses placeholder settings. | Rehearsed on this computer in a clean copy with no `.env.local`: everything passed. **Never run on GitHub itself.** |
| **Versions and releases** | `CHANGELOG.md`, [RELEASING.md](RELEASING.md): numbering rules, how to cut a release tag, the recommended pull-request routine, how to go back (Vercel rollback first). | Written. First tag planned at the end of Phase 12, only on your word. |
| **Search engines and sharing, indexing still OFF** | `robots.txt` (disallows everything until launch), an empty sitemap, `noindex` on every page, a canonical address on public pages, a sharing picture (drawn in code, 1200 by 630), social-card tags, a web app manifest, a real favicon, an Apple touch icon, and PNG icons, all drawn from the SONORA mark. **One switch, `SONORA_ALLOW_INDEXING`, turns indexing on at launch.** | 20 browser tests on the built site, 12 unit tests, a visual look at the picture and icons. |
| **Honest wording** | Footer, Settings audio text, "page not found" text, landing badge and the README no longer say untrue things ("no music or voice is streamed", "SONORA preview", "demo player", "Phase 3"). The status page now lists the missing privacy policy, terms and account deletion as not available. | Browser test pins the footer; the Settings wording is changed but **not seen in a browser** (it needs a sign-in). |
| **Environments** | [ENVIRONMENTS.md](ENVIRONMENTS.md): local, preview, production; what each may connect to; how to create the test project. [ENVIRONMENT_CHECKLIST.md](ENVIRONMENT_CHECKLIST.md) and `.env.example` list the new setting. | Written. |

## 2. How the build check decides

| Where it runs | What happens |
| --- | --- |
| Vercel **Production** | Stops if `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is missing; if the site address is not `https://`, is `localhost`, ends with `/`, or differs from `config/environments.json`; if the database is not the production project in that file; if a secret (service-role) key sits in the public-key setting or exists on the host at all; if Spotify is half set up or its return address is wrong; if the cookie secret is under 32 characters. **Warns** (does not stop) about no YouTube key, no cookie secret, no TURN relay. |
| Vercel **Preview** | Stops if it would use the **production** database, or if indexing is on. |
| `next dev` | Warns only (for example "this copy is connected to the PRODUCTION database"). |
| A laptop or GitHub's checks | Stops only for things that are never right (a `NEXT_PUBLIC_` name that looks like a secret; a secret key in the public setting). |

`config/environments.json` holds the two public production addresses (the site and the database). Both are visible to every visitor already (the database address is in the live site's response headers). The check lives in `config/`, **outside the app**: a test makes sure nothing under `src/` imports it, so it never reaches a browser. It is also why it may name the Supabase secret key, which the app code must never do.

## 3. Files

**Created (24):** `config/environment-check.ts`, `config/environments.json`, `.github/workflows/ci.yml`, `CHANGELOG.md`, `docs/ENVIRONMENTS.md`, `docs/RELEASING.md`, `docs/PHASE12A_FOUNDATIONS.md` (this), `docs/PHASE12_AUDIT_AND_PLAN.md` (written earlier), `scripts/make-icons.mjs`, `src/config/indexing.ts`, `src/lib/seo/metadata.ts`, `src/app/robots.ts`, `src/app/sitemap.ts`, `src/app/manifest.ts`, `src/app/opengraph-image.tsx`, `src/app/twitter-image.tsx`, `src/app/favicon.ico`, `src/app/apple-icon.png`, `public/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `tests/unit/environment-check.test.ts`, `tests/unit/seo.test.ts`, `tests/e2e/search-and-sharing.spec.ts`.

**Modified (21):** `next.config.ts` (runs the check), `src/app/layout.tsx` (indexing switch, sharing card), `src/app/icon.svg` (now the real mark; was a purple bars icon), `src/config/site.ts` (honest description, colours), `src/config/env.schema.ts` (declares the new setting), `src/config/foundation-status.ts`, `src/app/(auth)/{login,signup,forgot-password,reset-password}/page.tsx`, `src/app/(marketing)/{page,status/page}.tsx`, `src/app/(app)/not-found.tsx`, `src/components/layout/site-footer.tsx`, `src/features/landing/components/hero-copy.tsx`, `src/features/settings/components/settings-view.tsx`, `tests/e2e/public-pages.spec.ts` (one longer time allowance), `README.md`, `.env.example`, `docs/ENVIRONMENT_CHECKLIST.md`, `docs/DEVELOPMENT_PROGRESS.md`.

**Migrations:** none. **Database tables, security rules (RLS), storage:** no change. **New dependency:** none (the icons are drawn with the Playwright browser already installed for tests; the sharing picture uses Next.js's own image tool). **New setting:** `SONORA_ALLOW_INDEXING` (optional, not secret; unset = hidden from search).

## 4. What was tested, and what was not

**Tested (all on this computer):**

| Check | Result |
| --- | --- |
| Types, style | clean |
| Unit and database tests | **2,998 tests in 121 files, all passing** (was 2,955; +43) |
| Browser tests (Chromium, desktop and phone) | **106 passing** (was 86; +20). After the last change: **9 clean runs in a row**, while the computer was heavily loaded by other apps (load average 20 to 30) |
| `npm audit` (shipped packages) | 0 vulnerabilities |
| **Rehearsal of GitHub's checks**: a clean copy with no `.env.local`, only the placeholder settings, `npm` types, style, tests, build, browser tests | all passed (106 browser tests) |
| Real `next build` with bad settings | Production with wrong database and `localhost`: **stopped, 4 problems listed**. Production with nothing set: **stopped, 3 listed**. Preview using the production database: **stopped**, exit code 1. A good local build: passes with one warning (below). |
| 14 deliberate breaks (wrong database allowed, preview allowed production, secret key not recognised, secret names allowed, production never stops, indexing always on, robots forgets signed-in pages, sitemap lists a signed-in page, layout hard-coded to "index", build skips the check, sharing picture dropped, setting missing from the list, manifest icon missing, login page stops being "never listed") | **All 14 caught** (one was missed at first; a test now catches it) |
| Two more breaks through a real build and the browser tests (indexing on; footer says "SONORA preview") | caught by 10 browser tests; files restored and re-checked |
| Live site, read-only | The database address in the live site's response headers **equals** the one in `config/environments.json` |
| Sharing picture and Apple icon | Looked at: the real mark on Arctic Night |
| Footer and landing wording | Read in the built site in the browser pane |

**Not tested, said plainly:**

- **The GitHub workflow has never run on GitHub.** The rehearsal ran the same commands on Node 26 (this computer); GitHub will use Node 22. A first run may still find something (for example a browser-install step).
- **I cannot see Vercel's production values**, so I do not know that Vercel's `NEXT_PUBLIC_APP_URL` is exactly `https://sonora-qyc5.vercel.app` (no trailing slash). **If it differs, the first production build after this is pushed will fail on purpose** with a message naming the setting. **The live site stays up** (the previous deployment keeps serving). It is worth a 30-second look before pushing; see section 6.
- The new Settings audio wording and the "page not found" wording need a sign-in, so I did not look at them in a browser (they are one-line text changes).
- `next dev` printing its warning was unit tested, not seen in a real `next dev` start (your own dev server is still running the old code until you restart it).
- **Browser tests are timing-sensitive on a busy computer** (section 5): before one small change, 3 runs out of about 15 failed on timeouts when the computer was overloaded.
- Indexing ON has only been tested at the unit level (robots, sitemap, tags), because it needs a different build. That is how it should be until launch.
- Sharing cards were not tried in a chat app or a social site (that needs a public address).
- The manifest gives an icon and a name for "add to home screen"; there is **no offline mode and no service worker**.

## 5. Browser tests that timed out on a busy computer

Three full runs (out of about 15) failed during 12A. In the clearest one, two "fits the screen" tests (home page and sign-in page, desktop) timed out at 30 seconds, and the whole run took 1.6 minutes instead of 40 seconds. At that moment the computer's load average was **about 27** (Chrome updating, WindowServer, Blender and other apps; not my servers). These tests are from 11F, not new in 12A: they resize the window five times and the home page redraws its 3D scene in software every time. **I gave that one test the same longer allowance (90 seconds) the keyboard test already has** (`tests/e2e/public-pages.spec.ts`; the only change to an existing test). The other failure was in a run I did not capture by name, before this change.

After the change: **9 full runs in a row, 106 of 106, at a load average of 20 to 30.** This matters because GitHub's test computers have no graphics chip and are slower than a laptop, so the first GitHub run is more likely to show timing trouble than a logic error. If it does, the right fix is again a longer allowance, not a retry.

## 6. What is yours to do (I touch none of these)

1. **Before I push:** in Vercel, Project Settings, Environment Variables (Production), check that `NEXT_PUBLIC_APP_URL` is exactly `https://sonora-qyc5.vercel.app`, no slash at the end. (Do not tell me the value of anything else.)
2. **Create the test Supabase project** (steps in [ENVIRONMENTS.md](ENVIRONMENTS.md) section 3). Needed for 12C.
3. **Vercel function region to Seoul (`icn1`)**, then I re-measure (decision 5).
4. **Two-step sign-in** on GitHub, Vercel and Supabase (decision 10).
5. **GitHub branch protection on `main`** once the checks have run once, so you can pick the exact check name from the list ([RELEASING.md](RELEASING.md) section 4).
6. **For 12B:** a support address, who operates SONORA and in which country, to fill the legal drafts. I will not use your personal address.

## 7. Leftovers I noticed and did not change (my judgement; all are for later steps)

- **Sample and demo content is still in the signed-in app and on the landing page** (Home dashboard demo catalogue, `/discover/sample`, `/library/sample`, sample rooms on Rooms, the demo room view, the landing page's sample rooms and listeners). Each is labelled sample or demo. Whether to **hide or remove** them before launch is your decision: 12E (landing) and 12F (final summary). Hiding them touches several pages, which is why I did not do it as a "copy fix".
- **Settings switches that change nothing** (notification and audio options) are saved on your device and now say so; the Privacy tab already says "Not active yet" for two. Making them real, or removing them, is a product decision.
- "Delete account · coming soon" is still there (12B builds it).
- Version in `package.json` is still `0.1.0` (set at the release in 12F).

## 8. The decision

Approve 12A, then I start 12B (legal drafts, account deletion with its migration, data export, reporting people and messages, support page). Commit and push only on your word.
