# SONORA: environments

Written 2026-12-15 (Phase 12A). SONORA runs in three places. This page says what each one is for, what it must and must not be connected to, and what stops a mistake.

## 1. The three places

| | **Local** (your computer) | **Preview** (a Vercel preview of a branch or pull request) | **Production** (the live site) |
| --- | --- | --- | --- |
| Address | `http://127.0.0.1:3000` (or `localhost`) | A temporary `*.vercel.app` address per change | `https://sonora-qyc5.vercel.app` today; your own domain later |
| Database | **A test Supabase project** (see section 3). Until it exists, `.env.local` points at the real one: be careful | **Its own test project only. Never production** | The production Supabase project only |
| Who uses it | You | You and reviewers | Real people |
| Indexed by search engines | No | **Never** | Only after launch is approved (`SONORA_ALLOW_INDEXING=true`) |
| Spotify / YouTube / GIPHY keys | Your own, in `.env.local` | Optional, only if you want to test those features | The production keys, in Vercel |
| How it gets there | `npm run dev` | Pushing a branch (Vercel builds it) | Merging into `main` (Vercel builds and publishes it) |

**Today:** there is one Supabase project and it is production **and** the development database (audit finding H-2). Creating a second, free, test project and pointing `.env.local` at it fixes that; it is the user's action (section 3).

## 2. What stops a mistake: the build check

At the start of every `next build` (and as a warning at `next dev`), `config/environment-check.ts` reads the settings and refuses to continue if they are wrong. It prints **names and reasons, never values**. `config/environments.json` holds the two public addresses that mean "production" (the site and the database). Both are in every visitor's browser anyway; neither is a secret.

| Where the build runs | How it is recognised | What happens |
| --- | --- | --- |
| Vercel **Production** | `VERCEL_ENV=production` | **Stops** if `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is missing; if the app address is not `https://`, is `localhost`, ends with `/`, or is not the address in `config/environments.json`; if the database address is not the production project in that file; if the "publishable" key is really a secret (service-role) key; if a Supabase secret key is set at all; if Spotify is half set up or its return address is not `<app address>/auth/spotify/callback`; if the cookie secret is shorter than 32 characters. **Warns** about no YouTube key, no cookie secret, no TURN relay, an unusual key format, indexing switched on with a `vercel.app` address. |
| Vercel **Preview** | `VERCEL_ENV=preview` | **Stops** if it is connected to the **production** database, or indexing is switched on. |
| `next dev`, `vercel dev` | the Next.js phase | Only **warns**, for example when this copy is connected to the production database. |
| A laptop or GitHub's checks | no `VERCEL_ENV` | Stops only for things that are never right (a secret named `NEXT_PUBLIC_...`, a secret key in the public-key setting). Warns about the production database. |

If the production site moves to a new domain, change `config/environments.json` **in the same commit** as the Vercel setting; the check will not let the two disagree.

The check can only protect what Vercel runs. It cannot see a value you change in the Supabase dashboard.

## 3. Creating the test project (your action, once)

This is also step 12C's prerequisite. **The full guide, including a snag found on 2026-12-15 (the Free plan allows only 2 active projects and you have 2), is [TEST_PROJECT.md](TEST_PROJECT.md).** The short version follows. Everything here is in the Supabase dashboard; I never do it for you.

1. Supabase dashboard, **New project**, a name such as `sonora-test`, a database password stored in your password manager (not in a file, not sent to me). Pick the same region as production if you can. **Tick "Grant API access to new tables automatically"** (production has it).
2. In the new project, **SQL Editor**: run the migrations. One paste: `node scripts/combine-migrations.mjs` writes `supabase/.temp/test-project-setup.sql` with all of them in order (or run them one at a time in file-name order, as on production).
3. **Authentication, URL Configuration:** Site URL `http://127.0.0.1:3000`; Redirect URLs `http://127.0.0.1:3000/**` and `http://127.0.0.1:3403/**` (the live tests). Turn **Confirm email** off for the test project only, so test accounts do not need an inbox (the free email limit is 2 an hour).
4. **Project Settings, API Keys:** copy the project address and the **publishable** key into your own `.env.local` (replace the two `NEXT_PUBLIC_SUPABASE_*` lines) for ordinary development, and into `.env.e2e.local` for the live tests (`npm run e2e:live`, see [TEST_PROJECT.md](TEST_PROJECT.md)). Never the secret key.
5. Run `npm run dev`. The warning "connected to the PRODUCTION database" should be gone.

Nothing in this file creates or changes any Supabase project.

## 4. Vercel settings that matter

- **Production-only variables.** The six that exist today are Production-only. That is right: a preview then has no database and shows "accounts are not set up", which is safe.
- To give previews working accounts, create the test project and add its two `NEXT_PUBLIC_SUPABASE_*` values to the **Preview** environment (never the production values).
- **Function region.** The functions run in Washington (`iad1`) and the database is in Seoul. Every signed-in page waits for several trips across the Pacific. Setting the region to Seoul (`icn1`) in Vercel, Project Settings, Functions, is a recommended change of yours; I re-measure afterwards. People far from Seoul are not helped by moving the database, only the site's trips to it.
- **Deployment Protection** is on for previews (Vercel Authentication). That is right for previews; the production address is public.

## 5. After a change

1. Run `npm run build` locally. The first lines show the check's verdict for a local build.
2. After a Vercel setting change, redeploy: environment variables are read at build time.
3. `https://<address>/api/health/ready` says ready.
4. Record the change in [ENVIRONMENT_CHECKLIST.md](ENVIRONMENT_CHECKLIST.md).
