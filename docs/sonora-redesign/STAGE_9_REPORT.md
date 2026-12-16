# Stage 9 report: final audit, optimization and production readiness

2026-12-17, local branch `stage-9-final` (on top of Stage 8). **Not committed, not pushed, not live.** I deployed nothing and changed no setting in Vercel, Supabase, Spotify, Google or GitHub.

## The short version

- **The audit found no critical problem.** It found 4 high, 12 medium and 13 low items. 15 are fixed in this stage and one turned out to be a false alarm; the rest are listed with the reason (most need a decision or an action that is yours).
- **The 3D costs about half of what it did** and looks the same: the home page's opening view went from 343 draw calls and 317,000 triangles to 266 and 160,000, at the same 60 frames a second.
- **Every automated check passes** on the final code: 3,312 unit and database tests, 230 browser tests in Chromium, 337 in Firefox and Safari's engine, both stages' acceptance scripts in all three, the page-speed budgets, the audit of packages. The unsteady sign-in keyboard test from Stage 8 is explained and fixed.
- **What I could not do** is everything that needs a second person, a real phone, or typing a password: those rows of the test matrix say NOT TESTED or PARTIAL, with the reason.
- **Readiness, plainly:** the code is ready to be published as the hidden early-access site it already is. It is **not** ready to be announced as an open public service: the project's own launch check still reports six blockers, all of them decisions or actions of yours (section 16).

**Approved by you as built on 2026-12-17.** The approval does not change what sections 8, 16 and 18 list as open, yours, PARTIAL or NOT TESTED.

## 1. Full project audit

How it was done: I read the project's documents and the eight stage reports, ran the project's own launch check, and had five read-only sweeps go through the whole code base at once (about 690 files, 67,000 lines, 22 migrations): security and database rules; loading, error and empty states with accessibility; code quality and dead code; search and sharing data with deployment; and the cost of every 3D scene. Each finding below was then checked by me in the file before I acted on it; one turned out to be a false alarm and is listed as such.

| # | Severity | Finding | Outcome |
| --- | --- | --- | --- |
| 1 | High | About 56 places called a server action with no handling for a dropped connection: a spinner could run for ever, a change stay on screen that never happened, or the whole room page be replaced by the error screen | **fixed** (one helper, used everywhere, with a test that keeps it so) |
| 2 | High | Sign-in, sign-up and password reset have no rate limit of SONORA's own; Supabase's limit probably sees Vercel's address, not the visitor's | **open**: needs a CAPTCHA or a database-backed limiter, both your decision (section 8) |
| 3 | High | Migration 21 is not run, so account deletion, data download and reporting answer "not available yet" on the live site | **open: yours** |
| 4 | High | A full browser-test run failed most of the time on the sign-in keyboard test | **fixed**: cause found (the test pressed Tab while the page's loading screen was still up) |
| 5 | Medium | Changing a password checked the current password with no limit on tries | **fixed** (5 a minute, as for deleting the account) |
| 6 | Medium | The dashboard's "Recommended rooms" and "Friends online" show sample content without saying so (known since Stage 1) | **fixed**: both now carry a "demo" line. Removing them is still your choice |
| 7 | Medium | Signed-in pages relied on robots.txt and the sign-in redirect alone to stay out of search engines | **fixed**: they now say "noindex" themselves |
| 8 | Medium | The home universe drew 343 draw calls and 317,000 triangles, over the project's own Stage 1 targets, because the mirror floor drew the whole scene twice | **fixed** (section 4) |
| 9 | Medium | Data fetches in the library and search had no time limit: a hung request showed "loading" for ever | **fixed** for the shared fetch (15 s); two smaller ones remain (section 16) |
| 10 | Medium | Toast messages vanished after 4.5 s even while being read, and some screen readers did not announce them | **fixed** |
| 11 | Medium | The profile page's "More" menu could not be used with the keyboard | **fixed** |
| 12 | Medium | A room's member list is not filtered by blocks or privacy settings; joining has no block check | **open**: needs a migration and your decision on what a member may see |
| 13 | Medium | Migration 22 (hide rooms hosted by someone you blocked) is not run | **open: yours** |
| 14 | Medium | The content security policy only reports; it allows inline scripts | **open**: turning it on is a step for after a quiet period of reports |
| 15 | Medium | Supabase dashboard items still open per the documents: Realtime public access, CAPTCHA and leaked-password checks, backups | **open: yours** |
| 16 | Medium | The cookie that holds the Spotify token is sealed only if `SONORA_COOKIE_SECRET` is set; the build only warns | **open**: making it compulsory would stop your build if it is not set in Vercel, so I did not |
| 17 | Low | The phone queue panel did not give the focus back when closed | **fixed**. It stays a non-modal panel on purpose (a backdrop would cover YouTube's player, which YouTube forbids) |
| 18 | Low | A cover picture whose address no longer works showed the browser's broken-picture mark | **fixed** |
| 19 | Low | The sign-in page's 3D accent went blank if the graphics chip dropped it | **fixed**: its picture comes back |
| 20 | Low | Four fields showed keyboard focus only by a border colour; the show-password button was 36 px | **fixed** |
| 21 | Low | No "https only" header of SONORA's own | **fixed** |
| 22 | Low | The sign-up page shared the site's general description | **fixed** |
| 23 | Low | A failed chat message was said not to be announced | **false alarm**: the failure block already carries `role="alert"` |
| 24 | Low | After a 3D failure there is no "try the 3D again" button; a reload brings it back | open |
| 25 | Low | Small touch targets remain in the player bar and on a failed message's Retry and Remove | open |
| 26 | Low | The old headphones hero (about 250 lines) is no longer reachable | open: the roadmap leaves its removal to your word |
| 27 | Low | 13 exported names nothing uses; three modules used only by tests (the planned media server, music rights) | open, harmless |
| 28 | Low | An expired session says "sign in again" in the library and search without a link to do it | open |
| 29 | Low | Older deployment documents say "not deployed", "nothing committed" and carry old test counts | noted in the new deployment guide |

Things the audit confirmed are in good order: no secret database key anywhere and none committed (1,061 tracked files checked); every route and server action checks who is asking and validates its input; row-level security on all 45 tables with no open policy; private rooms readable by members only; playlists changeable by their owner only; redirects safe; cookies not readable by scripts; no unused package; no leftover debugging; no missing clean-up of listeners or live connections; colour contrast meets AA everywhere measured.

## 2. Critical issues discovered

**None.** Nothing was found that exposes private data, lets one person act as another, or breaks a whole page.

## 3. Issues resolved

| What | Where |
| --- | --- |
| A dropped connection during any action is now an ordinary "it failed" the page already handles | `src/lib/actions/attempt.ts` (new), used at 56 calls in 30 files; `tests/unit/actions-attempt.test.ts` |
| The sign-in keyboard tests wait for the form itself | `tests/e2e/keyboard.spec.ts` |
| Password checks limited to 5 a minute when changing a password | `src/features/auth/actions.ts` |
| Demo labels on the dashboard's two sample cards | `src/features/dashboard/components/dashboard-view.tsx` |
| Signed-in pages marked "noindex"; sign-up has its own description | `src/app/(app)/layout.tsx`, `src/app/(auth)/signup/page.tsx` |
| "https only" header | `next.config.ts` |
| Shared data fetch gives up after 15 s with its own message | `src/features/library/api-client.ts` |
| Toasts: announced, held while pointed at or focused, warnings stay 9 s | `src/components/providers/toast-provider.tsx` |
| Profile "More" menu: focus moves in, arrow keys, Escape, outside press, focus returns | `src/features/social/components/profile-actions.tsx` |
| Queue panel returns the focus when closed | `src/features/player/components/queue-sheet.tsx` |
| Broken cover address shows the fallback icon | `src/components/music/artwork-image.tsx` (new), `catalog-art.tsx`, `result-row.tsx` |
| Sign-in page's 3D accent falls back to its picture on a lost graphics context | `src/components/three/scene-frame.tsx` |
| Visible focus ring on four fields; 44 px show-password button | `queue-panel.tsx`, `voice-controls.tsx`, `message-bubble.tsx`, `password-field.tsx` |
| The 3D optimizations | section 4 |

## 4. 3D performance improvements

**The main finding:** on capable computers the Midnight room's floor is a real mirror, and a mirror draws the whole scene a second time, every frame, from underneath. That second drawing included the two other rooms and the far places of the journey, which a blurred floor a few metres across hardly shows. So nearly everything on the home page cost double.

**What changed**

1. **The mirror draws only what it can show.** The two other rooms and the journey's places and walkways are kept out of the mirror's second drawing (`out-of-mirror.tsx`). They are drawn once instead of twice. Nothing else about them changes: they are lit, pointed at and clicked as before.
2. **Shapes drawn finer than the eye can see were trimmed:** thin lines of light have four sides instead of six and small rings fewer steps; the bands of the music core's shell have as many rows as their height needs (the eight bands were 15,000 triangles and are 6,000); the small spheres, the album cases' rounded edges, the listeners' portrait rings and a handful of rings in the rooms likewise. The same trims apply to the footer's sculpture.

**Measured** on the production build, 1440 × 900, this computer's graphics chip:

| View of the home page | Draw calls before | after | Triangles before | after | Frame rate |
| --- | ---: | ---: | ---: | ---: | --- |
| Opening view | 343 | 266 | 317,000 | 160,000 | 60 |
| Rooms | 383 | 286 | 338,000 | 171,000 | 60 |
| Discover | 180 | 124 | 174,000 | 99,000 | 60 |
| Friends | 121 | 88 | 153,000 | 88,000 | 60 |
| Library | 173 | 119 | 140,000 | 84,000 | 60 |
| Listening | 310 | 219 | 216,000 | 119,000 | 60 |
| The whole world | 567 | 379 | 425,000 | 209,000 | 60 |
| Footer, sound on | 134 | 134 | 103,000 | 66,000 | 60 |

Travelling the whole journey: 60 frames a second, no task over 50 ms, memory 48 MB. Before-and-after pictures of the same views show no difference I can see (two are in section 17).

**What was looked at and left alone, and why**

- **Drawing on demand while "Pause motion" is on** would save the most for someone who pauses, but every moving part (camera, hover fades, the power control) would have to learn to ask for its own frames. Too risky for a last stage; listed as future work.
- **Merging rings of the same material** would save about 30 more draw calls; it changes how the rooms are built.
- **Halving the mirror's resolution** needs a careful look at the picture first.
- **Shadows and heavy post-processing:** there are none to optimise. The glow pass exists only on capable computers.
- **Textures:** all drawn in the browser, small (at most 512 px), made once per scene and freed with it.
- **Memory and leaks:** counts of what each scene holds are the same before and after repeated use (home 324 geometries and 54 textures; footer 69 and 25), in three browser engines.
- **Loading:** the home page loads no 3D code on a phone; the far places are built only once you scroll; the footer's scene is fetched only as it comes near. Unchanged, and re-measured.

## 5. Desktop optimization

- The 3D savings above are all on the desktop ("full") version, which is where the mirror and the glow are.
- A laptop that turns out too slow is moved by itself to the lighter version (seen happening in Firefox on this computer, which draws 3D with the processor).
- Layout was checked at 1366 × 660, 1440 × 900 and wider in the earlier stages' scripts, re-run on this build: Chromium 39/39, Safari's engine 37/37, Firefox 32/32 for the journey and Chromium 46/46, Safari's engine 45/45, Firefox 42/42 for the footer.
- Page speed (lab, desktop profile): home page first large paint 100 ms, 809.8 KB; the plain pages 440 to 471 KB of their 500 KB limit.

## 6. Mobile optimization

- A phone gets **no 3D code at all** unless "View in 3D" is pressed: a picture of the universe, six plain cards, and the footer's picture. With 3D asked for it gets the lighter version with fewer particles (3,000 grains in the footer instead of 14,000).
- The phone home page is 491.8 KB of its 500 KB budget; first large paint 1,284 ms on the lab's pretend slow phone; layout shift 0.
- Nothing depends on hovering: every hint also appears on a tap, and (fixed in Stage 8) stays after the finger lifts.
- Touch targets: the show-password button is now 44 px. The ones still under 44 px are listed in section 16.
- Ordinary scrolling is never taken over (unit tests read the source for it).
- **All of this is browser emulation.** No real phone or tablet was used.

## 7. WebGL fallback

| Situation | What happens | Checked |
| --- | --- | --- |
| No WebGL, data saver, or 3D drawn by the processor | the still pictures; "View in 3D" only where the device could draw it | automated, Chromium without a graphics chip |
| The 3D code throws | the picture; the rest of the page is untouched | existing error boundaries; unit and browser tests |
| **The graphics chip drops the picture** (context loss) | home hero: back to its picture, and the journey becomes the plain list. Footer: back to its picture, the power control still works. Sign-in page accent: back to its picture (new) | **tested in this stage** by taking the context away on the production build: no blank area, no console error |
| Less motion asked for | one still frame; nothing travels or fades | automated, three engines |
| Too slow | moved to the lighter version | seen in Firefox |

Never a blank page: the page's words, links and buttons do not depend on the 3D at all.

## 8. Backend and security audit

A static review of all the server code and all 22 migrations (nothing was run against the live database, and I cannot see the Supabase or Vercel dashboards).

**In order**

- **Keys:** SONORA uses no service-role key; the configuration has no place for one and the production build stops if one is set. No key, token or password is in any tracked file. `.env.local` is ignored by git and in no commit.
- **Who is asking:** every route that changes data checks that the request comes from SONORA's own pages and that the person is signed in; the person's id always comes from the session, never from the request.
- **Input:** all of the roughly 70 server actions validate what they are sent.
- **Row-level security:** on for all 45 tables, with no rule that lets everyone through and nothing granted to anonymous visitors. About 200 privileged database functions each fix their search path and are closed to the public.
- **Rooms:** a non-member cannot read a private room's members, queue, playback, chat, voice or screen sharing. Live channels are private and require membership.
- **Messages, playlists, storage:** private messages need a friendship; playlists can be changed by their owner only; files can be written only into one's own folder.
- **Sign-in:** safe redirects, script-proof cookies, the same answer whether or not an address has an account.

**Fixed in this stage:** the password-check limit, the "https only" header, the "noindex" on signed-in pages (section 3).

**Open, by severity**

| Severity | Item | Whose |
| --- | --- | --- |
| High | No rate limit of SONORA's own on sign-in, sign-up and password reset | yours to choose: CAPTCHA (a new service) or a limiter in the database (a migration) |
| High | Migration 21 not run | yours |
| Medium | Member list ignores blocks and privacy; joining has no block check | a migration, after your decision |
| Medium | Migration 22 not run | yours |
| Medium | Content security policy is report-only | later, after reading its reports |
| Medium | Realtime public access, CAPTCHA, leaked-password check, backups | yours, in the Supabase dashboard |
| Medium | Spotify cookie sealed only if the secret is set | set `SONORA_COOKIE_SECRET` in Vercel |
| Low | A chat file's type check can be skipped by calling the database directly (storage still refuses dangerous types) | acceptable |

**Packages:** `npm audit --omit=dev` reports 0 vulnerabilities.

No database change was made and no migration was written in this stage.

## 9. Authentication testing

| Flow | Status | Evidence |
| --- | --- | --- |
| Protected routes send a stranger to sign-in and bring them back | PASS | browser tests for all protected routes, three engines |
| Sign-in form: fields, errors, keyboard, show password | PASS | browser tests; 407 unit tests of the sign-in code, cookies, redirects and validation |
| Error handling (wrong password, unknown address, unconfirmed) | PASS (code) | unit tests of the error mapping; not tried against the live service in this stage |
| Sign-up, sign-in, sign-out, session kept across pages | PARTIAL | tried live with one account on 2026-12-12 (before the redesign); the code is unchanged; **not repeated**: I never type passwords |
| Email confirmation link, forgotten password, password reset | NOT TESTED live | the built-in sender allows about two emails an hour, to members of your Supabase organisation only |
| Change password | NOT TESTED live | code path covered by tests; the new limit is covered by the limiter's tests |
| "Remember me" | NOT TESTED live | covered by the cookie tests |

## 10. Music provider testing

| Item | Status | Evidence |
| --- | --- | --- |
| Search across YouTube and Spotify, results, errors, rate limits | PASS (code) | 630 unit tests of search, the catalogue, the player, playlists and the library; **no live call was made in this stage** (the keys are yours and each call uses your quota) |
| Spotify sign-in, token refresh, track look-up, web player | PARTIAL | worked live with your account on 2026-12-13; unchanged since; not repeated |
| YouTube room: shared play, pause and position | PARTIAL | worked live with one account in two tabs on 2026-12-13; two real machines never tried |
| **Spotify playback synchronised between listeners** | **not a feature** | Spotify's terms forbid it; each listener plays on their own account. Nothing in the site claims otherwise |
| Missing or broken artwork | PASS | fallback icon for both (the second is new) |
| Provider disconnected or unavailable | PASS (code) | handled states exist and are unit-tested; not provoked live |
| Queue and playlists: create, edit, delete, reorder | PASS (code) | unit and database tests; a dropped connection now undoes the change shown (new) |

## 11. Social functionality testing

| Item | Status | Evidence |
| --- | --- | --- |
| Friend requests, friendships, blocks, follows | PASS (code) | 542 unit and database tests of the social features; **never tried between two real accounts** |
| Room chat and private messages: send, reply, react, files | PASS (code) | 428 tests; one real text was sent live in an earlier phase; delivery between two accounts never tried |
| Voice and screen sharing | PARTIAL | confirmed with a second person on 2026-12-14; not repeated since; 485 tests |
| Profiles and privacy settings | PASS (code) | database tests of the rules; the member-list gap in section 8 is the exception |
| Feed, insights, achievements, notifications | PASS (code) | their unit and database tests; approved in Phase 10 without a two-account test |
| Signed-in pages still load on this build | PASS (looking only) | with your signed-in session on the local production build: Home, Rooms, Discover, Friends, Library, Messages, Profile, Settings, Feed and People each load with no error screen and no console error; the three 3D bands draw; the dashboard shows the new demo labels. Nothing was pressed, no room was opened, and Insights and Achievements were not opened (opening them writes) |

## 12. Accessibility improvements

Made in this stage: the keyboard menu on profiles; focus returned by the queue panel; toasts announced and held; visible focus rings on four fields; a 44 px show-password button; the spoken state and keyboard use of everything added in Stages 7 and 8 re-checked by their scripts.

Confirmed by the audit: dialogs trap and return focus (native dialogs); every icon button has a name; every picture has alternative text or is marked decorative; form fields have labels and their errors are tied to them; colour contrast is AA or better in both themes; every 3D action has an ordinary button or link.

Not done: no screen reader was used; the items in section 16.

## 13. Browser compatibility results

| Browser | How it was tested | Result |
| --- | --- | --- |
| Chromium (the engine of Chrome and Edge) | the whole browser suite, the journey and footer scripts with a real graphics chip, the page-speed lab | 230 browser tests pass; journey script 39/39, footer script 46/46 |
| Safari's engine (WebKit), desktop and phone size | the cross-browser suite and both scripts | included in the 337 that pass; journey script 37/37, footer script 45/45 |
| Firefox | the cross-browser suite and both scripts | included in the 337 that pass; journey script 32/32, footer script 42/42 |
| **Google Chrome, Microsoft Edge, Safari themselves** | **not tested**: the test tools drive the engines, not the branded browsers | |
| **Real phones and tablets** | **not tested** | |

WebGL drawing, scrolling, the camera, back and forward, refresh, and responsive layouts are covered by those runs. Sign-in and the music services are covered only as far as section 9 and 10 say.

## 14. Performance measurements before and after

"Before" is the Stage 8 commit; "after" is this stage's final code; same computer, same scripts.

| Measure | Before | After |
| --- | ---: | ---: |
| Home, opening view: draw calls | 343 | 266 |
| Home, opening view: triangles | 317,000 | 160,000 |
| Home, whole-world view: draw calls | 567 | 379 |
| Home, whole-world view: triangles | 425,000 | 209,000 |
| Footer scene: triangles | 103,000 | 66,000 |
| Frame rate (this computer) | 60 | 60 |
| Phone home page, total download | 491.3 KB | 491.8 KB |
| Phone home page, first large paint (LCP) | 1,336 ms | 1,284 ms |
| Phone home page, layout shift (CLS) | 0 | 0 |
| Phone home page, blocked time | 29 ms | 33 ms |
| Phone home page, script | 288.6 KB | 289.1 KB |
| Desktop home page, first large paint | 92 ms | 100 ms |
| Desktop home page, total download | 809 KB | 809.8 KB |

Budgets (phone): 2,500 ms, 0.1, 300 ms, 350 KB of script, 500 KB in all: all met.

Not measurable here: **Interaction to Next Paint** as Google defines it needs real visitors; the lab's nearest figure is the delay of a click during loading (104 ms on the phone profile). Field data of any kind: the site has no visitors' measurements. First Contentful Paint on the phone profile: 1,144 ms.

## 15. Production build results

| Check | Result |
| --- | --- |
| `npm run build` | succeeds |
| Type check, lint | clean |
| Unit and database tests | **3,312 passed** (141 files; 4 new) |
| Browser tests, Chromium | **230 passed**, 2 skipped by design; three full runs in a row before the last changes, and the final run |
| Browser tests, Firefox and Safari's engine | **337 passed**, 11 skipped by design |
| Page-speed lab, both halves | passes every budget |
| Package audit | 0 vulnerabilities |
| Journey script (Stage 7's 22 tests), production build | Chromium 39/39, Safari's engine 37/37, Firefox 32/32 |
| Footer script (Stage 8's 22 tests), production build | Chromium 46/46, Safari's engine 45/45, Firefox 42/42 |
| `npm run launch:check` | 6 blockers, all owner items (section 16) |

## 16. Remaining limitations

**The launch check's six blockers (yours):** the legal facts; the legal review; migration 21 confirmed live; the final version number; a dated changelog section; the 17 boxes of the launch checklist (backups, your own email sender, two-step sign-in on the dashboards, branch protection, a relay for voice, and the rest).

**Open findings from section 1:** 2, 3, 12 to 16, 24 to 29.

**Never verified:** a real phone, tablet or screen reader; the branded browsers; two real people doing anything but voice and screen sharing; sign-up, password reset and "remember me" on the live service since the redesign; live calls to YouTube and Spotify in this stage.

**Smaller things left as they are:**

- Two smaller fetches (`popular-music`, the likes list) still have no time limit.
- Touch targets under 44 px: the small icon buttons in the player bar and queue panel (36 px), the toast's close button (32 px), Retry and Remove on a failed message.
- The phone queue panel is not a modal dialog (YouTube's rule), so the Tab key can leave it.
- The root loading screen has nothing to focus; a Tab pressed during it goes to the browser's own bar.
- A paused 3D scene is still redrawn every frame.
- Stages 4 to 9 are not merged; the live site shows Stages 1 to 3.

## 17. Screenshots of the final experience (production build, this stage's code)

| | |
| --- | --- |
| Home, opening view, after the optimization | ![entrance](screenshots/stage9-entrance-desktop.jpg) |
| Listening station: the mirror floor, after | ![listening](screenshots/stage9-listening-desktop.jpg) |
| The same view before (Stage 7), for comparison | ![before](screenshots/stage7-listening-desktop.jpg) |
| The whole world | ![everything](screenshots/stage9-everything-desktop.jpg) |
| The final scene | ![footer](screenshots/stage9-footer-desktop.jpg) |
| Phone: home | ![phone home](screenshots/stage9-phone-home.jpg) |
| Phone: footer | ![phone footer](screenshots/stage9-phone-footer.jpg) |
| Sign-in page | ![sign in](screenshots/stage9-login-desktop.jpg) |

Earlier stages' pictures of the rooms, the places, the journey and the footer's transformation are in their own reports; nothing in them changed to the eye.

## 18. Final test matrix

| Area | Status | Evidence |
| --- | --- | --- |
| Homepage | PASS | loads with 3D, headline and links in three engines (journey script check 1); browser tests of the landing page; lab speed within budget |
| 3D environments | PASS | drawn in three engines; draw calls, triangles and frame rate measured at every station; object counts steady |
| Room exploration | PARTIAL | pointing, preview panel, Join and Create buttons pass with a stand-in list and as a signed-out visitor; **a real join has never been performed** (no public room exists) |
| Listening room | PARTIAL | the room header's code is covered by unit tests and was seen in one real room in Stage 5; **no real room was opened in Stages 6 to 9** |
| Music providers | PARTIAL | 630 tests pass; live use last confirmed 2026-12-13 with one account; Spotify is never synchronised between listeners, by design |
| Chat | PARTIAL | 428 tests pass; delivery between two real accounts never tried |
| Discover | PASS (page), PARTIAL (data) | the page and its 3D band pass their tests and scripts; real search not called in this stage |
| Friends | PARTIAL | tests pass; the ring has never been seen with real friends; requests between two accounts never tried |
| Library | PASS (code) | unit and database tests; the band's shelves follow the page's tabs (Stage 6 script) |
| Camera journey | PASS | Stage 7's 22 tests re-run on this build: Chromium 39/39, Safari's engine 37/37, Firefox 32/32 |
| Cinematic footer | PASS | Stage 8's 22 tests re-run on this build: Chromium 46/46, Safari's engine 45/45, Firefox 42/42 |
| Authentication | PARTIAL | protection and forms PASS in three engines; live sign-up, reset and change not tested (section 9) |
| Supabase security | PASS (static), NOT TESTED (live) | full review of rules and functions, 190 security tests and the database tests pass; the live database and dashboards were not inspected; open items in section 8 |
| Mobile experience | PARTIAL | every phone-size check passes **in emulation**; no real device |
| Accessibility | PARTIAL | keyboard, focus, names, contrast checked and improved; no screen reader used |
| Production build | PASS | builds; all suites pass on it (section 15) |

PASS means it was run in this stage and passed. PARTIAL means some of it was, and the rest is named. Nothing is marked PASS on the strength of an assumption.
