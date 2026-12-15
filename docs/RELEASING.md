# SONORA: releasing

Written 2026-12-15 (Phase 12A). How a change gets from your computer to the live site, how versions and tags work, and how to go back. **Nothing in this file has been run yet on GitHub**: the automatic checks (section 2) were written and tested only as far as a computer here can, and the first real run will be the first time GitHub runs them.

## 1. How a change reaches the live site

Today: **a push to `main` publishes to https://sonora-qyc5.vercel.app within minutes.** There is no gate between a push and the public. The recommended routine, which needs two switches that are yours to flip (section 4):

1. Work on a branch, push it. Vercel makes a **preview** of it (an address only you can open) and GitHub runs the automatic checks.
2. Open a **pull request** into `main`. Read the checks; open the preview.
3. Merge only when the checks are green. Vercel publishes `main`.
4. For a release, tag it (section 3).

## 2. The automatic checks (`.github/workflows/ci.yml`)

Run on every pull request and every push to `main`, on GitHub's computers, with **no secrets** and placeholder settings that point at nothing real:

| Check | What it catches |
| --- | --- |
| `npm ci` | The lock file and `package.json` disagree |
| `npm run typecheck` | Type mistakes |
| `npm run lint` | Style and common mistakes |
| `npm test` | The 2,900+ unit and database tests (every migration runs in an embedded Postgres) |
| `npm run build` | A build that fails, including the environment check |
| `npm run e2e` | Real-browser checks of the public pages: they load, work by keyboard, fit a phone, meet the accessibility checks |
| `npm audit --omit=dev --audit-level=high` (separate job, not required) | A shipped package with a known high or critical problem |

Limits, said plainly: the browser tests do not sign in, so signed-in pages are not covered by them (that needs the test project, Step 12C). The actions are pinned to a major version (`@v4`), not to an exact commit. The workflow uses Node 22, the oldest version SONORA supports; the computer here runs a newer one.

## 3. Versions, tags and the changelog

- **Numbers:** `MAJOR.MINOR.PATCH`. Before the public launch everything is `0.x`. A phase is a minor step (`0.12.0`); a fix on top is a patch (`0.12.1`). **`1.0.0` is the official public launch**, and only you decide that.
- **Release candidates:** `v0.12.0-rc.1` for a build you want to try before calling it done.
- **The changelog:** [CHANGELOG.md](../CHANGELOG.md). Every change worth knowing about goes under "Unreleased" as it is made; at a release the section is renamed to the version and date.
- **Cutting a release** (only on your word, because pushing a tag is public):
  1. Make sure `main` is green and the changelog is up to date.
  2. Set `version` in `package.json` and `package-lock.json` (`npm version 0.12.0 --no-git-tag-version`), and rename the changelog's "Unreleased" heading.
  3. Commit that as "Release v0.12.0".
  4. `git tag -a v0.12.0 -m "SONORA v0.12.0"` then `git push origin main v0.12.0`.
  5. Vercel publishes the commit; the tag only names it.

## 4. Switches that are yours to flip (I never change these)

- **GitHub, Settings, Branches, add a rule for `main`:** require a pull request, require the check **"Checks and browser tests"** to pass, block force pushes and deletion. Until you do this, nothing stops a direct push to `main`.
- **Turn on two-step sign-in (2FA)** on GitHub, Vercel and Supabase. Anyone who gets into one of those can change or publish the site.
- **Vercel, Project Settings, Git:** leave "Production Branch" as `main`. With the rule above, a merge into `main` is the only way to publish.

## 5. Going back

| Problem | Fastest way back | Notes |
| --- | --- | --- |
| A bad deployment | Vercel, **Deployments**, pick the last good one, **Promote to Production** (or "Instant Rollback") | Takes seconds, changes no code and no data. Your first move. |
| A bad code change that is merged | `git revert <commit>` on a branch, pull request, merge | Keeps history; Vercel publishes the fix |
| A bad database migration | The matching `.down.sql` in `supabase/rollbacks/` where one exists, or the notes in [MIGRATION_ROLLBACK.md](MIGRATION_ROLLBACK.md) | Needs you in the SQL Editor. Roll the **site** back first only if the old code still works with the new database; check the notes. |
| A wrong setting in Vercel | Fix it, redeploy | Variables are read at build time. |

A rollback of the site never rolls back the database, and a database rollback never rolls back the site. Decide which one is broken first. Backups: see [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) (there are none yet on the Free plan).
