# SONORA: environment checklist

Written 2026-12-15 (Phase 11F). Everything the live site depends on that is **not in the code**: environment variables (names only; **never put a value in this file**), and the settings in the Supabase, Vercel, Spotify and Google dashboards. Use it to set up a new copy (a test project, a new host) or to check the live one after something changed. Values are read from the code (`src/config/env.schema.ts`, `.env.example`) and from the dashboards during the Phase 11 audit; where I could not see a value I say so.

**Rule:** a name beginning `NEXT_PUBLIC_` is sent to every browser; everything else stays on the server. Never add `NEXT_PUBLIC_` to a secret. The app starts and builds with none of these set (accounts then say "not set up").

## 1. Environment variables (Vercel and `.env.local`)

From Phase 12A a **production build checks these before it publishes** and stops with a plain message if one is missing or wrong (rules in [ENVIRONMENTS.md](ENVIRONMENTS.md)). Names only, never values.

| Name | Needed? | Secret? | What it is | If missing or wrong |
| --- | --- | --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | **Yes, for accounts** | No (public) | The site's own address, `https://...`, no trailing slash. Local: `http://localhost:3000`. | Links in emails and the sign-in return address are wrong. |
| `NEXT_PUBLIC_SUPABASE_URL` | **Yes** | No | The project address, `https://<project-ref>.supabase.co`. | Every signed-in page stays closed ("accounts are not set up"). |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | **Yes** | No (public by design; Row Level Security protects the data) | Starts with `sb_publishable_`. | Same as above. |
| `SPOTIFY_CLIENT_ID` | For Spotify | No (a public identifier; there is no client secret: PKCE) | The Spotify app's id. | Spotify connect and search say it is not set up; YouTube still works. |
| `SPOTIFY_REDIRECT_URI` | For Spotify | No | `<NEXT_PUBLIC_APP_URL>/auth/spotify/callback`, **exactly** as saved in the Spotify dashboard. Locally Spotify only accepts `http://127.0.0.1:3000/...`, never `localhost`. | Spotify sign-in is refused. |
| `SONORA_COOKIE_SECRET` | Recommended | **Yes** | At least 32 random characters (`openssl rand -hex 32`). Encrypts the Spotify connection cookie. | Without it the cookie is stored as readable text inside an HttpOnly cookie (as before). Changing it signs people out of Spotify (they reconnect); nothing else. |
| `YOUTUBE_API_KEY` | For YouTube search | **Yes** | A YouTube Data API v3 key, restricted to that one API in Google Cloud. About 100 searches a day for the whole app. | YouTube search says it is not set up; pasted links still work. |
| `YOUTUBE_REGION_CODE` | Optional | No | Two letters; the "most popular" chart. Default `US`. | Default used. |
| `GIPHY_API_KEY` | Optional | **Yes** | For GIF search in chat. New keys are "beta" (about 100 searches an hour for the whole app). | The GIF tab says GIFs are not set up; emoji and stickers work. |
| `CHAT_MAX_UPLOAD_MB` | Optional | No | 1 to 50 (the storage bucket's own ceiling is 50). Default 25. | Default used. |
| `SONORA_ALLOW_INDEXING` | Launch day only | No | Exactly `true` lets search engines list the public pages (robots.txt, sitemap, the page tags). Anything else, or unset, keeps SONORA hidden from search. **Production only.** The build refuses it in a Preview. Needs a redeploy. | Hidden from search engines (the right state until launch is approved). |
| `VOICE_STUN_URLS` | Optional | No | Comma-separated `stun:` addresses. Empty means Google's public STUN servers. | Public STUN is used. |
| `VOICE_TURN_URLS` | **Strongly recommended before real use** | No | `turn:` / `turns:` addresses of a TURN relay. | **Voice and screen sharing cannot connect on strict networks** (some offices, schools, mobile carriers). I cannot see whether your Vercel project has these set. |
| `VOICE_TURN_SECRET` | With a TURN relay (best) | **Yes** | A coturn shared secret; short-lived credentials are made per request. | Falls back to fixed credentials if given, else no relay. |
| `VOICE_TURN_USERNAME`, `VOICE_TURN_CREDENTIAL` | Or these two, together | **Yes** | Fixed credentials from a hosted TURN service (shown to signed-in room members). | No relay. |
| `VOICE_TURN_TTL_SECONDS` | Optional | No | 300 to 86400; default 3600. | Default used. |

**Removed in Phase 11A, do not set:** `SUPABASE_SECRET_KEY`, `LIVEKIT_*`, `MUSIC_PROVIDER_*`. The app does not use them; a secret that is not needed should not exist on a public host (a test keeps the secret key out of the code). If they are still set in Vercel, delete them.

**Vercel itself:** Node 22.12 or newer (`package.json`, "engines"); set the variables for **Production** (and Preview only if you want preview deployments to work with real accounts, which you should not for a database holding real people). Push to `main` publishes automatically; there is no staging environment yet.

## 2. Supabase dashboard (your project)

| Setting | Should be | Why | Seen on 2026-12-15 |
| --- | --- | --- | --- |
| Authentication, URL Configuration, **Site URL** | `https://sonora-qyc5.vercel.app` (your real address) | Emails build their links from it. | Yes, matches |
| Authentication, URL Configuration, **Redirect URLs** | `https://sonora-qyc5.vercel.app` and `https://sonora-qyc5.vercel.app/**`; plus local entries if you test locally | Where sign-in may return to. | Yes, those two |
| Authentication, **email sender** | **Your own SMTP sender** | The built-in sender allows **2 emails an hour for the whole project** (sign-up confirmations and password resets together). **This is the first thing that breaks when more than two friends sign up.** | **Not done**: still the built-in sender (audit H1) |
| Authentication, Rate Limits | Leave as is, or raise only after SMTP | Sign-in and sign-up: 30 requests per 5 minutes per address. | Seen |
| Authentication, Attack Protection | **CAPTCHA on** (Cloudflare Turnstile is free) before an open launch; leaked-password protection is a Pro feature | Bots creating accounts. | **Off** (audit M5; decision yours; the code is not built for it) |
| Project Settings, Data API, **Exposed schemas** | `public` only. **Must not include `private`** | The ten membership helpers live in `private` so browsers cannot call them (migration 19). | Not changed by me |
| Realtime, Settings, **Allow public access to channels** | **Off** once you are happy | SONORA only joins **private** channels (a test checks every join asks for `private: true`), so the public path is unused attack surface. | **On** (audit M4; you flip it, then open a room and check live updates still work) |
| Storage buckets | `avatars`, `profile-covers`, `room-covers` (pictures), `chat-media` (private) | Created by migrations 1, 7, 11, 13. | Not changed |
| Database, **Backups** | Pro plan for daily backups, or your own export routine | [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) | **None** (Free plan) |
| Database, Advisors | Security: no new warning; Performance: 0 warnings | Run after every migration. | Performance 0 warnings; Security the 110 warnings read on 2026-12-15 |
| Free plan limits | 200 concurrent live connections, 100 events a second, small database, project paused after inactivity | Capacity is **not measured** (Step 11E). | Read from the dashboard |

## 3. Spotify (developer dashboard)

- **Redirect URIs:** `https://sonora-qyc5.vercel.app/auth/spotify/callback` (and `http://127.0.0.1:3000/auth/spotify/callback` for local), **exactly** as `SPOTIFY_REDIRECT_URI`.
- **Users and access:** an app in development mode only works for people you add by their Spotify email. Anyone else can still use YouTube rooms, chat, friends and everything else.

## 4. Google Cloud (YouTube) and GIPHY

- **YouTube key:** restrict it to "YouTube Data API v3". The daily allowance is shared by everyone; when it runs out searches say so and resume the next day.
- **GIPHY key:** keep it server-side only (it is a secret here).

## 5. After any change here: check

1. `https://<your address>/api/health` says ok and `/api/health/ready` says ready.
2. Sign in, open a room, send a message, open Friends (live updates arrive).
3. If you changed Supabase auth URLs, sign out and in again; if you changed a key, redeploy.
4. Update this file with what you changed and the date.
