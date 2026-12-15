# SONORA: browsers and devices

Written 2026-12-16 (Phase 12D). What SONORA needs, what it was tested on, and what is known not to work. **Read the last column of the first table: most of it has not been tried on a real phone or a real Safari.**

## 1. What I would promise, and why

| Browser | Version I would say is supported | Why that number |
| --- | --- | --- |
| Chrome, Edge (desktop and Android) | **111 or newer** | Next.js 16's own floor is Chrome and Edge 111; Tailwind 4's is Chrome 111. |
| Firefox (desktop) | **128 or newer** | Tailwind 4's floor is Firefox 128 (Next.js says 111). |
| Safari (Mac and iPhone/iPad) | **16.4 or newer** | The floor of both Next.js 16 and Tailwind 4. |
| Anything older, Internet Explorer, old Android browsers | Not supported | They cannot run the framework. **There is no "your browser is too old" page**: such a visitor sees a broken page. Not built; a small decision for you (section 5). |

*These floors come from the frameworks' own documentation as I know it, not from a test against those old versions: I could not run Chrome 111, Firefox 128 or Safari 16.4 here. Treat them as the promise to make, and the test column below as what is actually proven.*

## 2. What was actually tested

| Engine | Where | Result | Not covered |
| --- | --- | --- | --- |
| **Chromium 160** (Playwright's build) | Desktop size and phone size (an emulated phone: the screen size, touch, and, for the speed lab, a slowed processor and "slow 4G") | **178 browser tests pass**, every run | A real phone; Chrome on Android |
| **Firefox 162** (Playwright's build) | Desktop size | **All 89 tests pass** in every run | Real Firefox versions near the 128 floor; Firefox on Android |
| **WebKit 27.2** (Playwright's build of Safari's engine; **not Safari itself**) | Desktop size and phone size | **All pass** (5 keyboard tests are skipped on the phone size, below), **except for an occasional single timing failure under load: about 1 full run in 4** (a keyboard test before I made it wait for the page to finish starting, a sign-in redirect that took 9 seconds in the last one), each passing when run alone. Treat WebKit results as "passes, with some timing noise on a busy computer" | Real Safari on a Mac; real iPhone and iPad (media, WebRTC, audio and full-screen all differ from this build) |

Every test here covers only what a **signed-out** visitor can open (the home page, sign-in, sign-up, legal pages, redirects, headers, keyboard use, accessibility checks, sideways overflow). **Nothing signed-in has been tried in any browser but the maker's own Chrome**, and voice, screen sharing and music playback have not been tried in Firefox or Safari at all (they need a live project: [PHASE12C_TEST_SETUP.md](PHASE12C_TEST_SETUP.md)).

Run them yourself: `npm run e2e:cross` (Firefox and WebKit; after `npm run build`). The two browsers are already installed on this computer by Playwright.

## 3. What each feature needs (and what happens without it)

| Feature | Needs | If missing |
| --- | --- | --- |
| Sign in, rooms, chat, library | Any browser in section 1 | n/a |
| **Voice chat** | WebRTC and a microphone, over HTTPS | The panel says "This browser cannot do voice chat. Try a recent Chrome, Edge, Firefox or Safari." |
| **Screen sharing: sharing** | `getDisplayMedia`: **desktop browsers only**. **Not iPhone, not iPad, not Android phones.** | The panel says "This browser cannot share its screen. Use a recent Chrome, Edge, Firefox or Safari on a computer. Phones and tablets can watch." |
| Screen sharing: watching | WebRTC; on iPhone the video can go full screen only through its own button (handled) | n/a |
| **YouTube rooms** | The YouTube player (any browser above) and, for synced start, each person's own player | The player's own message |
| **Spotify rooms** | Spotify Premium and protected-media support (**desktop browsers; Spotify does not support its web player on phone browsers**) | "This browser cannot run Spotify's player (it needs protected-media support)..." |
| The 3D picture on the home and sign-in pages | A mouse or trackpad, WebGL, a normal connection, and **not** a phone | The still picture stays (by design; see [scene-policy.ts](../src/components/three/scene-policy.ts)) |
| Sound starting | Safari only starts audio after a tap or click; SONORA creates its audio on the click | n/a (handled in code) |

## 4. What the code uses that is newer than the floor

I counted the newer features the code and styles use; none is newer than the floors above, **except** the one marked. Support numbers are from my memory of MDN and caniuse and **not checked online here**.

| Feature | Used in | Needs about | Notes |
| --- | --- | --- | --- |
| CSS `color-mix()` | 8 files | Chrome 111, Firefox 113, Safari 16.2 | within the floor |
| CSS `oklch()` | 2 files | Chrome 111, Firefox 113, Safari 15.4 | within the floor |
| `dvh` units | 12 files | Chrome 108, Firefox 101, Safari 15.4 | within the floor |
| `<dialog>` with `showModal()` | the pop-up windows | Chrome 37, Firefox 98, Safari 15.4 | within the floor |
| The `inert` attribute | 2 files | Chrome 102, Firefox 112, Safari 15.5 | within the floor |
| `BroadcastChannel`, `crypto.randomUUID()`, `AbortSignal.timeout()` | sign-out across tabs, ids, server calls | Safari 15.4 to 16 | within the floor |
| `backdrop-filter` | glass panels | Safari wants the `-webkit-` prefix | the prefix is there |
| **`field-sizing: content`** (Tailwind `field-sizing-content`) | the message box and the edit box grow as you type | Chrome 123; **Firefox: not yet** (as far as I know); Safari: recent versions only | **A progressive extra:** where it is missing the box keeps a fixed size with `min-h-10`/`max-h-40` and scrolls. Not a break. |

## 5. Things I noticed and did not change

- **No "browser too old" page.** A visitor on a browser below the floor sees a broken or blank page. A small page that says "SONORA needs a newer browser" is easy to add; whether it is worth it for a friends-first launch is your call.
- **Safari's Tab key** visits only text fields unless "Press Tab to highlight each item on a webpage" is on in Safari's settings; **Option+Tab** reaches links and buttons. That is Safari's design, not a fault in SONORA, and the keyboard tests press Option+Tab in WebKit for that reason. A screen-reader or keyboard user on a Mac usually has full keyboard access on already.
- **iPhone Safari** has no Tab-key navigation without an external keyboard, so the Tab-walking test is skipped for the iPhone-size WebKit run.
- **Real devices:** use [MANUAL_TEST_CHECKLIST.md](MANUAL_TEST_CHECKLIST.md), section D.
