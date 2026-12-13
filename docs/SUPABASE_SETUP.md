# SONORA: Supabase setup (accounts, profiles and pictures)

This is the list of things that must be done **in the Supabase dashboard** (and in your local `.env.local`) before sign-up, email confirmation, password reset, profiles and profile pictures work for real. The code cannot do these for you: they are settings on your Supabase project.

Nothing in this file contains a real key. The only secrets involved never go in documentation, code or Git.

Status of each step on the project used during development is tracked at the bottom ("What has and has not been checked").

---

## 1. Environment variables

Create `.env.local` in the project root (it is ignored by Git; `.env.example` shows the shape).

| Variable | Where to find it in the dashboard | Required for this phase? |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Project Settings → Data API (or the project's Home page): "Project URL" | **Yes** |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Project Settings → API Keys: the key that starts with `sb_publishable_` | **Yes** |
| `NEXT_PUBLIC_APP_URL` | You choose it: `http://localhost:3000` while developing, your real site address later | **Yes** (defaults to `http://localhost:3000`) |
| `SUPABASE_SECRET_KEY` | Project Settings → API Keys: the `sb_secret_` key | **No.** Nothing in this phase needs it. Do not add it until a feature needs it. |

The *publishable* key is designed to be public: it only identifies the project, and everything it can do is limited by the Row Level Security rules in the migration. The *secret* key bypasses those rules and must never be in browser code, documentation or Git (SONORA only reads it in `src/config/env.server.ts`, which cannot be imported by browser code).

If the two required Supabase variables are missing, SONORA still starts: the sign-in pages say "Accounts are not set up on this server yet", and every protected page stays closed.

---

## 2. Run the database migration

1. Dashboard → **SQL Editor** → **New query**.
2. Open `supabase/migrations/20261212190000_profiles_and_avatars.sql` from this repository, copy the whole file, paste it, and press **Run**.
3. Expect "Success. No rows returned".

What it creates (all explained inside the file): the `profiles` table with Row Level Security, the trigger that makes a profile for every new account, and the public `avatars` storage bucket with its policies. It is safe to run twice, and safe on a project that already has users (they get a profile too).

Check it worked: **Table Editor** shows `profiles`; **Storage** shows an `avatars` bucket (public, 2 MB limit).

If you use the Supabase CLI instead: `supabase link --project-ref <your ref>` then `supabase db push`.

---

## 2b. Rooms, queue and music migration (migration 2)

Needed for real rooms. Same steps as above:

1. Dashboard → **SQL Editor** → **New query**.
2. Open `supabase/migrations/20261213150000_rooms_queue_playback.sql`, copy the whole file, paste it, press **Run**. Expect "Success. No rows returned". It is safe to run twice.
3. Check: **Table Editor** shows `rooms`, `room_members`, `room_invites`, `room_queue_items` and `room_playback_state`, each with Row Level Security on.

**Realtime settings (do this before testing live updates):** Dashboard → **Realtime** → **Settings** → make sure **"Allow public access" is OFF** (private channels only). The migration adds the rule that lets only room members receive a room's messages. If this is not set, the room page still works: it falls back to refreshing every few seconds and says so on screen.

**Spotify (optional):** `SPOTIFY_CLIENT_ID` and `SPOTIFY_REDIRECT_URI` in `.env.local`; the redirect URI must match, character for character, the one registered in the Spotify dashboard (locally `http://127.0.0.1:3000/auth/spotify/callback`). Open SONORA at `http://127.0.0.1:3000` (not `localhost`) when connecting Spotify, and sign in to SONORA again there because cookies belong to the address. (`next.config.ts` lists `127.0.0.1` under `allowedDevOrigins`; without it the development server serves the page but its scripts do not run on that address, so buttons do nothing. This setting is development only.) No Spotify client secret is used. For a deployed site, add the production callback `https://<your domain>/auth/spotify/callback` in the Spotify dashboard and set `SPOTIFY_REDIRECT_URI` to it in the host's environment settings.

---

## 2c. Liked songs and recently played (migration 3)

Needed before liked songs and "Recently played" can be saved. Until it is run, SONORA says "Your library is not set up on this server yet" and nothing else breaks. Same steps as before:

1. Dashboard → **SQL Editor** → **New query**.
2. Open `supabase/migrations/20261213190000_liked_and_recent_tracks.sql`, copy the whole file, paste it, press **Run**. Expect "Success. No rows returned". It is safe to run twice.
3. Check: **Table Editor** shows `user_liked_tracks` and `user_recently_played`, each with Row Level Security on (3 policies on the first, 2 on the second).
4. Reload SONORA's Library page. The red/blue "not set up" note should be gone.

The migration only adds two tables and two functions. It does not touch profiles, rooms or the avatars bucket, and it stores no song titles, artists or covers: only the provider (Spotify or YouTube) and the song's id.

---

## 2d. Playlists (migration 4)

Needed before playlists can be saved. **Run migration 3 (section 2c) first**: migration 4 reads the liked-songs table. Until migration 4 is run, SONORA says "Playlists are not set up on this server yet" in the Playlists tab and the playlist dialogs, and nothing else breaks.

1. Dashboard → **SQL Editor** → **New query**.
2. Open `supabase/migrations/20261213210000_playlists.sql`, copy the whole file, paste it, press **Run**. Expect "Success. No rows returned". It is safe to run twice.
3. Check: **Table Editor** shows `playlists` and `playlist_tracks`, each with Row Level Security on.
4. Reload SONORA's Library, open the **Playlists** tab: the "not set up" note should be gone and "New playlist" should work.

The migration adds two tables and nine functions. It does not touch profiles, rooms, the liked-songs tables or the avatars bucket, and it stores no song titles, artists or covers: only the provider and the song's id.

---

## 2e. Saved albums and followed artists (migration 5)

Needed before albums can be saved and artists followed. It needs only the accounts from migration 1 (it does not need migrations 2 to 4). Until it is run, Save and Follow say "Saved albums and followed artists are not set up on this server yet" and the Library's Albums and Artists tabs show the same sentence; nothing else breaks.

1. Dashboard → **SQL Editor** → **New query**.
2. Open `supabase/migrations/20261213230000_saved_albums_followed_artists.sql`, copy the whole file, paste it, press **Run**. Expect "Success. No rows returned". It is safe to run twice.
3. Check: **Table Editor** shows `user_saved_albums` and `user_followed_artists`, each with Row Level Security on and 3 policies.
4. Reload SONORA's Library and open the **Albums** tab: the "not set up" note should be gone. Save an album from an album page and it should appear there.

The migration adds two tables and two small functions. It does not touch profiles, rooms, liked songs, playlists or the avatars bucket, and it stores no album or artist names, covers or dates: only the provider (Spotify) and the provider's id.

---

## 3. Sign-in settings

Dashboard → **Authentication** → **Sign In / Providers** (the exact menu names change now and then):

- **Email** provider: enabled.
- **Confirm email**: **ON**. (`docs/SECURITY_PLAN.md` requires this. With it off, anyone could create an account with an address they do not own, and SONORA would sign them straight in.)
- **Password requirements**: minimum length **8**, and require letters and digits, to match SONORA's own form rules. SONORA's forms ask for 8 to 72 characters with at least one letter and one number; the Supabase setting is the second line of defence.
- **Leaked password protection**: available on the Pro plan and above. Turn it on if you have it.
- Leave all social providers off. The "Continue with Google / Apple" buttons are disabled placeholders.

---

## 4. URL configuration (where email links may point)

Dashboard → **Authentication** → **URL Configuration**:

- **Site URL**: `http://localhost:3000` while developing. SONORA's recommended email templates build their links from this value.
- **Redirect URLs** (an allow-list; links to any other address are refused):
  - `http://localhost:3000/**`
  - optional, if you run on another local port: `http://localhost:3300/**`
  - production: `https://<your-production-domain>/**` ← **placeholder.** Add it when you know the real address; this guide deliberately does not invent one. Change *Site URL* to the production address at launch.

---

## 5. Email templates (recommended: works from any device)

Dashboard → **Authentication** → **Email Templates**. Replace the links in two templates. The `token_hash` form lets the person open the email on a different device or browser than the one they signed up in; SONORA's `/auth/confirm` route verifies the token on the server.

**Confirm sign up**

```html
<h2>Confirm your email address</h2>
<p>Follow the link below to finish creating your SONORA account.</p>
<p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/dashboard">Confirm email address</a></p>
```

**Reset password**

```html
<h2>Reset your password</h2>
<p>We received a request to reset your SONORA password. Follow the link below to choose a new one.</p>
<p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery">Reset password</a></p>
<p>If you did not ask for this, you can ignore this email.</p>
```

If you leave the default templates (`{{ .ConfirmationURL }}`) SONORA still works through `/auth/callback`, **but only if the person opens the link in the same browser that requested it** (the browser holds a one-time secret). The `token_hash` templates above avoid that limit.

Known limitation: some email scanners open links before the person does, which uses up the one-time token ("link expired"). SONORA then shows its expired-link screen and offers a new link. Supabase documents the alternatives (a one-time code or a confirm button) if this becomes common.

---

## 6. Email sending limits (important for testing)

The built-in Supabase email service is for trying things out:

- it sends **2 emails per hour** for the whole project, and
- it only delivers to **members of your Supabase organisation** (other addresses fail with `email_address_not_authorized`).

So until you add your own SMTP provider (Authentication → Emails → SMTP Settings), test sign-up with an address that belongs to your Supabase organisation, and expect "We have sent a lot of emails recently" if you test more than twice in an hour. SONORA turns these Supabase errors into plain messages instead of showing raw errors. For real users you need a custom SMTP provider.

---

## 7. Run SONORA locally

```bash
cd ~/Documents/SONORA
npm install
npm run dev
```

Open http://localhost:3000. (Use port 3000 for live email testing so the *Site URL* above matches.)

---

## 8. What has and has not been checked

Phase 3 development used the project whose URL and publishable key were supplied by the owner in chat; those values live only in the local, Git-ignored `.env.local`.

| Item | State |
| --- | --- |
| Project reachable; email sign-up enabled; **Confirm email is on** (`mailer_autoconfirm: false`) | Checked live (read-only) |
| Migration run on the live project | **Done** (by the owner). `profiles` exists with 3 RLS policies, signed-out access is refused, and the `avatars` bucket exists |
| Sign-up, "check your email" screen, profile created by the trigger, sign-in with a password, session across pages and reloads, signed-in pages, edit profile, picture upload and removal, protected-route redirects, bounce from `/login`, sign-out | **Tested live** (2026-12-12, one real account) |
| Sign-in with an unknown account; password-reset request for an unknown address | Tested live (generic messages) |
| Site URL, Redirect URLs, email templates | Saved by the owner. **Not readable from outside**, so not independently verified. The first confirmation link ended on the "link expired" screen even though the account is confirmed; check that the "Confirm sign up" template contains the `/auth/confirm?token_hash=` link |
| Confirmation link end to end, password reset by email, change password, remember me, sign out of all devices, cross-tab sign-out, rules between two real accounts | **Not tested live.** The built-in email limit (2 per hour) blocks repeated email tests |
