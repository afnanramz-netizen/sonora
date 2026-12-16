# SONORA Phase 12E: the landing page

**Status:** built and tested 2026-12-16, **waiting for your approval. Nothing is committed (12A to 12E are uncommitted together), nothing is pushed or deployed, and I changed no dashboard setting.** This is step 12E of [PHASE12_AUDIT_AND_PLAN.md](PHASE12_AUDIT_AND_PLAN.md). You approved 12D ("Approve, start 12E").

## 1. The short version

The home page keeps its look (Arctic Glass × Liquid Chrome, the chrome headphones, the glass cards, the same fonts and motion) and **now says only what is true**. The old page had made-up rooms with counts ("3 sample rooms"), a row of sample people, claims the code does not keep ("everyone is on the same second", "hosts decide who can share", "host controls for busy rooms"), and buttons that sent a visitor into pages that need an account. All of that is gone or rewritten. I added a **FAQ**, a **"What to expect today"** section that is the Build status page's own list, and a **"Built to be trusted"** section. **No screenshots**: under your choice D there is no test project to take real ones from, and I will not use your account or your friends'.

## 2. What changed, section by section

| Section | Before | Now |
| --- | --- | --- |
| **Hero** | Badge "Early access · sample content"; five sample people "They are not real people"; buttons "Create a Room" (opened a demo dialog) and "Explore Music" (a closed page) | Badge **"Early access"**; the headline unchanged; one honest sentence about what SONORA is; buttons **"Create your account" and "Sign in"** for a visitor, **"Open SONORA" and "Your rooms"** for someone already signed in (the page is built ahead and swaps once it has read the cookies); a note: *no ads, no tracking, runs in your browser, music plays through YouTube and Spotify, not through SONORA* |
| **How it works** | Step 3 "Everyone hears the same moment"; six tiles that linked to pages a visitor cannot open (and to a demo room that does not exist) | Steps that match the product; **six tiles that jump to their sections on the same page** |
| **Features (showcase)** | Four sections with claims the code does not keep | **Five** sections (shared listening, voice, screen sharing, music search, **friends and messages**, new) with claims checked against the docs and code (below). Each illustration is badged **"Illustration"** and says *"Made-up people and songs, for illustration."* |
| **Featured rooms** (made-up rooms) | "Demo rooms" with fake counts | **Removed**, replaced by **"What to expect today"**: the Working and Limited lists straight from [the Build status page](../src/config/foundation-status.ts), so the two can never disagree |
| **A room for every mood** | Cards that linked into the app with "3 sample rooms" | The same five moods, **no links, no counts** |
| **Built to be trusted** (new) | n/a | Three facts: private by default (new profiles are friends-only), no ads and no tracking, your music stays with YouTube and Spotify. Links to the Privacy Policy, Terms and Guidelines |
| **FAQ** (new) | n/a | **Eleven questions** in native `<details>` (work by keyboard, screen reader and with scripts off) |
| **Closing panel** | "Create Your First Room" / "Explore Music" | The same two buttons as the hero |

**The claims that were wrong and are now right** (checked against [PHASE6](PHASE6_LISTENING_ENGINE.md), [PHASE7](PHASE7_VOICE_CHAT.md), [PHASE8](PHASE8_SCREEN_SHARING.md)):

| Was | Is | Because |
| --- | --- | --- |
| "Everyone is on the same second of the same song" | YouTube: each person who switches on "Follow the host" has their own player steered to the room; "how closely that holds on real connections is still being measured". Spotify: shared queue, **not kept in step** | sync was only simulated; Spotify cannot be synchronised |
| "Hosts decide who can share" | "The host and moderators can end a share"; up to 6 watch | any member may present; no switch to forbid it |
| "Host controls for busy rooms" (voice) | removed | the host cannot mute anyone in voice |
| "One-tap mute and deafen" | "One-tap mute, or join listen-only" | there is no deafen |
| "Crystal-clear voice", "Nothing is ever recorded" | "SONORA does not record it or store it" | SONORA can only vouch for itself |
| "Playlists and collections by mood" | "Search YouTube and Spotify, see what is popular, save tracks to your library and playlists" | what exists |

## 3. The owner's switch (so the page never runs ahead of the facts)

Two answers depend on something that has to be **seen to work on the live site first**: deleting an account and downloading your data, and reporting a person or a message. Both need migration 21 and a try by a person. [src/config/launch.ts](../src/config/launch.ts) has one flag, `accountTrustVerified`, **off today**. Off, the FAQ says they are "built ... and being checked before SONORA opens to everyone"; on, it says "Yes, both in Settings, Account". **You flip it, by hand, after step 12F's checklist has been done on the live site.** A test pins both versions and that it is off.

The same idea applies to the legal documents: the Build status entry "Legal documents are drafts" (shown on the landing page too) **disappears by itself** once the operator facts are filled in and the documents are marked reviewed ([legal.ts](../src/config/legal.ts)).

## 4. The 3D hero: measured, left alone

In 12D I flagged the 3D scene on the home page (about 250 ms of blocking on a real graphics chip). Before touching it I looked at what the blocking is: **two stretches of work, about 60 ms and 170 to 210 ms, half a second after the page loads** (the 3D library starting, then the scene being set up), once. **A click 0.3 s after load still answers in 120 to 130 ms**, inside the "good" limit, with or without the scene. Starting the scene later would move the hitch, not remove it, and the measurements give no sign that it hurts. So I **did not change it**, and I did not change the sign-in pages either: whether they should show a still picture on desktop (saving 270 KB) remains a **design call for you** (section 7). After the new page: phone LCP 1.04 s (was 1.03), blocked 52 ms (was 71), 426 KB (was 412); desktop with a real graphics chip: blocked 301 ms (was 361). Nothing got meaningfully heavier.

## 5. What was tested

| Check | Result |
| --- | --- |
| Types, style | clean |
| Unit and database tests | **3,171 tests in 131 files, all passing** (was 3,154 in 130; +17 for the landing page) |
| Ordinary browser tests (Chromium, desktop and phone) | **190 passing** (was 178; +12): the accessibility audit in both themes, no sideways overflow from 320 to 1920 px, keyboard use, reduced motion and the search/sharing tags **all still pass on the new page**, plus 6 new landing checks |
| Firefox and WebKit (`npm run e2e:cross`) | **280 passing, 5 skipped by design, none failing** this run |
| What the landing tests check | no sample people, demo badges or invented rooms; **the only numbers on the page are the three limits the code enforces (50 in a room, 8 in voice, 6 watching), checked against the constants**, plus the step numbers; no "users", "stars", "trusted by", percentages; the wrong claims above cannot come back; Spotify is said not to be in step; "not end-to-end encrypted" and "does not host music" are said; both versions of the switched answers; every tile jumps to a section that exists; every address the page links to inside the site exists; the questions open and close with the keyboard; one main landmark, one top heading, and the section order |
| **16 deliberate breaks** (a false "in sync", the switch pinned on, a wrong room size, sample people back, a dead tile, a demo badge, a hard-coded status list, a delete answer that ignores the switch, a recording claim, mock data in a section, the page pinning the switch, the hero losing its id, a wrong button address, an invented number, an unlabelled illustration, Spotify claimed to be in step) | **All 16 caught** (one was missed at first, and the check was widened) |
| Lab speed on the new page | within every budget; see section 4 |
| `npm audit` | 0 vulnerabilities |
| Clean-copy rehearsal of GitHub's checks (no `.env.local`, placeholder settings only) | types, style, all tests, build and all 190 browser tests passed. (My first attempt failed on 3 tests only because my copy had no git repository and lacked `.env.e2e.example`, which GitHub's checkout has; I fixed the copy, not the tests.) On this computer's Node 26; GitHub uses Node 22; **never run on GitHub itself** |

I looked at the page on desktop (dark and light) and phone, section by section.

## 6. Not done, and why

- **Real screenshots in a device frame** (your picture 5): there is no test project to take them from (choice D). The illustrations are made-up and labelled as such. This is the main thing the page lacks.
- **A floating mini-player pill showing "now playing"** (picture 2): any such pill would be invented, so I did not make one.
- **A countdown** (picture 1): SONORA is not "coming soon".
- **The owner health page** (picture 6): not wanted.
- **Social-proof numbers, quotes, logos**: none exist, so none are shown.
- **Signed-in visitors see "Open SONORA"** only after the page has read their cookies: that swap was tested in code (the buttons and the wiring) and **never seen with a real signed-in account** (no account is used here).
- The FAQ answers and the phone claims are as good as what has been tried: **nothing was tried on a real phone.**

## 7. Yours to decide

1. **Sign-in and sign-up on desktop: still picture only?** Saves 270 KB there; the 3D stays on the home page. A look change, so I did not make it.
2. **Read the page** (run `npm run dev` or ask for the screenshots) and tell me what is wrong or missing in plain words.
3. The page says *"Create your account"* while **sign-up is open to anyone**; whether the launch is open or by invitation is a launch decision for 12F.

## 8. The decision

Approve 12E, then I start **12F (the launch pack)**: `PRODUCTION_DEPLOYMENT.md`, `LAUNCH_CHECKLIST.md`, `POST_LAUNCH_MONITORING.md`, the release summary and the approval gate with the ten items from your brief, with every unproven item listed as such. Commit and push only on your word.
