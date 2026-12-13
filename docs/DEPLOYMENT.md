# Putting SONORA on the web (Vercel)

Written 2026-12-14. **SONORA is not deployed yet and has no public address.** This guide is what it takes to get one. It deliberately names no address: Vercel assigns it when the project is created (you will read it off the screen). Nothing here has been done for you; every step that needs your login or changes a live service is yours.

## 0. Decide what to put online first

| Option | What your friends get | Needs |
| --- | --- | --- |
| **A. Deploy the code on `main` now** (commit `3769784`, everything you approved) | Accounts, profile, Spotify and YouTube search and rooms, library, playlists, the player. **Friends is still the demo page.** Rooms work as before (one permanent invite link per room). | Nothing new in Supabase: migrations 1 to 5 are already applied. |
| **B. Deploy Phase 5 as well** (real friends, invitations, discovery) | Everything above plus real friends, invitation links, moderators, discovery. | Your approval of Phase 5, then **migrations 6 and 7 run**, then I commit and push. |

**Recommendation: A first, B when you have approved Phase 5.** Do not run migration 7 while the public site still runs the old code: migration 7 stops new rooms from getting the old permanent invite code, so the old "Copy invite link" button would have nothing to copy. Run the migrations and publish Phase 5 together.

## 1. What the site needs (settings, names only)

Set these in Vercel (section 3). Copy the values yourself from your local `.env.local`; do not paste them to anyone, including me.

| Name | Where the value comes from | Different from local? |
| --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | The address Vercel gives you, `https://...`, no trailing slash | **Yes** (local is `http://localhost:3000`) |
| `NEXT_PUBLIC_SUPABASE_URL` | Same as `.env.local` | No |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Same as `.env.local` | No |
| `SPOTIFY_CLIENT_ID` | Same as `.env.local` | No |
| `SPOTIFY_REDIRECT_URI` | `NEXT_PUBLIC_APP_URL` followed by `/auth/spotify/callback` | **Yes** (local is `http://127.0.0.1:3000/...`) |
| `YOUTUBE_API_KEY` | Same as `.env.local` | No |
| `YOUTUBE_REGION_CODE` (optional) | A 2-letter country, default `US` | No |

**Do not set** `SUPABASE_SECRET_KEY`, `LIVEKIT_*` or `MUSIC_PROVIDER_*`: the app does not use them yet, and a secret that is not needed should not exist on a public host. Names starting `NEXT_PUBLIC_` are baked into the site when it is built, so after changing one you must redeploy.

## 2. Pre-flight checks already done

| Check | Result (2026-12-14) |
| --- | --- |
| `npm run build` (production build) | Passes |
| `npx tsc --noEmit`, `npx eslint src tests --max-warnings=0` | Clean |
| `npx vitest run` | 46 files, 1131 tests pass |
| Production server started locally (`next start`) | See section 6 |
| `/api/health` | Answers `{"status":"ok","app":"SONORA"}` and reveals nothing else |
| Required Node version | `>=22.12.0` (set Vercel's Node to 22 or newer) |
| Secrets in the repository | `.env.local` is git-ignored; `.env.example` has names only |

## 3. Steps (you do these)

1. **Vercel account.** Sign in at vercel.com with your GitHub account (`afnanramz-netizen`). The free "Hobby" plan is for personal, non-commercial use, which fits a portfolio.
2. **Import the project.** *Add New, Project*, choose the private repository `afnanramz-netizen/sonora`. When GitHub asks which repositories Vercel may read, allow **only that one**. Leave the framework (Next.js) and build settings as detected. **Import the repository only once**: a second import creates a second project with its own address and its own (empty) settings, and every push then builds both. Under *Settings, General, Node.js Version* choose 22.x or newer.
3. **Add the settings from section 1** under *Environment Variables* (Production). For the first deploy you do not know the address yet: add everything except `NEXT_PUBLIC_APP_URL` and `SPOTIFY_REDIRECT_URI`, then press *Deploy*.
4. **Read your address** on the project page after the deploy (it looks like `https://<project>.vercel.app`; use exactly what is shown). Now add `NEXT_PUBLIC_APP_URL` (the address) and `SPOTIFY_REDIRECT_URI` (the address plus `/auth/spotify/callback`), then *Deployments, the latest one, Redeploy*. Until you redeploy, the links in sign-up and password-reset emails point to the wrong address. (The same-site check on forms uses the address a request arrives on, not this setting, so forms themselves are not affected.)
5. **Supabase, Authentication, URL Configuration.**
   - **Site URL:** your address. The email templates build their links from it, so confirmation emails sent from the live site point to the live site. (While it is set to the live address, an email requested on your own computer also links to the live site. Switch it back when you test emails locally.)
   - **Redirect URLs:** add `https://<your address>/**` next to the local entries you already have.
6. **Spotify dashboard.**
   - *Redirect URIs:* add `https://<your address>/auth/spotify/callback`, exactly as in `SPOTIFY_REDIRECT_URI`.
   - *Users and access:* a Spotify app in development mode only works for people you add by their Spotify email. Check the limit your dashboard shows. Anyone not added can still use SONORA, YouTube rooms and the library, but cannot connect Spotify.
7. **Check it** (section 5), then send the address to your friends.

## 4. Things your friends will hit (known, not hidden)

- **Sign-up emails.** Supabase's built-in email sender is meant for testing and allows only a few emails per hour for the whole project. If several friends sign up at once, some confirmation emails will not arrive. Fix: set up your own sender (*Authentication, SMTP Settings*, for example a Resend or Brevo account) or switch off email confirmation (*Authentication, Providers, Email*). Both are your decision; I have not changed either.
- **YouTube searches are shared.** The YouTube key allows roughly 100 searches a day for the whole app. Friends searching a lot will use it up; searches then say so and resume the next day.
- **Rate limits are per server copy.** The limits (120 writes a minute, 10 friend requests a minute, and so on) are counted in each server's own memory, so on Vercel they are softer than on your computer. Stronger, shared limits are in the hardening phase.
- **No Content-Security-Policy yet** (other security headers are on). Planned for hardening.
- **The site is hidden from search engines** (`noindex`); only people who have the address find it.
- **Same Supabase project as your own account.** Friends' accounts will live in the database you test with. That is fine for a portfolio; delete test accounts from *Authentication, Users* when you want a clean start.
- **A new person opening an invitation link** (Phase 5 only) is sent to sign in first and brought back to the link. After *signing up* and confirming their email they land on the dashboard, so they must open the invitation link again.

## 5. How to check the live site (after step 4)

1. Open `https://<your address>/api/health`: it must show `{"status":"ok","app":"SONORA"}`. Then open `/login`: it must show a sign-in form **without** the sentence "Accounts are not set up on this server yet". That sentence means `NEXT_PUBLIC_SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is missing from the build; add it under *Settings, Environment Variables* of the project that owns the address, then *Redeploy*.
2. Open the address, sign up with a second email, confirm it, sign in, edit the profile.
3. Create a YouTube room; copy its invite link; open it in a private window with a second account.
4. In *Settings* connect Spotify (only for people added in the Spotify dashboard).

I can run steps 1 to 4 for you in the browser **only for things that do not need a password**; I cannot sign in for you, and I cannot create the second account. Anything I do not run is reported as not tested.

## 6. Local production smoke test

Done 2026-12-14: `npm run build`, then `next start` on a spare port (the exact program Vercel runs), then:

| Check | Result |
| --- | --- |
| `/api/health` | 200, `{"status":"ok","app":"SONORA"}` |
| `/`, `/login`, `/signup`, `/status` | 200 |
| `/rooms`, `/friends`, `/rooms/join/<token>` signed out | 307 to `/login?next=...` (so an invitation link survives sign-in) |
| Unknown address | 404 |
| Signed-out API request | 401 `unauthenticated` |
| Security headers | `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy`, `no-store` on pages; no `X-Powered-By`; `noindex, nofollow` meta |
| Not tested | Anything that needs the real address (email links, Spotify redirect), the Vercel build itself, and the live database for Phase 5 |

## 7. Taking it down or going back

- *Vercel, Deployments:* find an earlier deployment and *Promote to Production* to go back; or *Settings, General, Delete project* to remove the public site. Your Supabase data is not touched either way.
- To stop friends signing up without removing the site: Supabase, *Authentication, Sign In / Providers*, switch off sign-ups.

## 8. After Phase 5 is approved (option B)

1. Run `supabase/migrations/20261214100000_friends.sql`, then `20261214120000_rooms_invitations.sql` in the Supabase SQL Editor.
2. Tell me; I try it locally with your account, then ask your permission to commit and push.
3. The push to `main` makes Vercel publish it automatically. Then the two-account live test (friend request, invitation, link, removal, close) can be done with a friend.
