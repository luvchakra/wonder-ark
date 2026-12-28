# Releases: from a merge to the live site (ARK-01)

WonderArk uses the release pipeline of wonderapps.biz. Every merge to `main` goes live by itself as
soon as Vercel has built it (the release starts at the merge, beside the build), and is recorded in the day's change request (`CHG-12`) on the WonderApps
portal with its tickets, version number, test results and history. The shared rules are in
`docs/releases.md` in the `wonder-apps` repository; this page is what is particular to WonderArk.

| Stage | What happens | Where |
|---|---|---|
| Checks | Types, lint, related unit tests, audit, database tests, build and "Stored data", on the pull request, before the merge | `ci.yml` |
| Tests and final check | Only when tests can stop a release | `release.yml` |
| Go live | The commit status "Release gate" turns green and Vercel switches https://ark.wonderapps.biz | `release.yml` |
| Live check | Beside the live version: the read-only checks in `apps/web/smoke/` | `release-tests.yml` |
| Tests | Beside the live version, only when they are switched on | `release-tests.yml` |

## The switches

On the portal's CI/CD page, for each app. A change applies from the next release.

| Switch | Default | When on |
|---|---|---|
| Run automatic tests | off | The automatic tests run for each release, beside it |
| Tests can stop a release | off | They run first, and a failure keeps the version off the live site |
| Check the live site | on | The live check runs beside the version, and a failure alerts the owner |

The automatic tests (`.github/actions/release-tests`) are every unit test, the full browser suite on a
throwaway database, and the read-only checks on the test site, which gets the new version first. The
browser suite never uses the test site: it creates accounts and flips platform-wide settings. When
tests can stop a release, the read-only checks also run on the exact version about to go live.

Whatever the switches say, a build that fails stays off the site, and a database change that can lose
stored data waits for the owner. Nothing else asks.

## Merging

Merge as soon as the checks are green. No thread waits its turn: releases queue by themselves, and if
several wait, the newest carries the others. Pull requests don't merge by themselves here, because
migrations are run by hand before the merge.

## What a pull request says

- `Fixes ARK-12` closes that ticket once the change is live. `Refs ARK-12` only comments on it.
- `Founder check:` followed by steps, one per line, shows them on the portal as worth a look. It
  holds nothing.
- Ticket numbers only, never ticket text: the repository and its logs are public.

## Database changes

Migrations are applied by hand, so run the SQL **before** merging: on the test database, then on
the live one. Add first, remove later: one release adds the new column or table, and a later
release removes the old one once nothing reads it. Both the old and the new version then work
with the database at every moment.

**A migration that can lose stored data** (drop, truncate, delete, rename, change of type, `set not
null`, or an `update` or upsert that overwrites existing values, also inside a `DO` block) needs the owner's yes
in the portal first:

1. Open the pull request before running the SQL on the live database.
2. Its "Stored data" check turns red, and the owner is asked by email and in the portal.
3. Don't merge it, and don't run its SQL on the live database, until that check is green. GitHub
   doesn't stop either: `main` has no required checks.
4. After a yes `release-approved.yml` runs the check again. It looks once an hour, and GitHub can
   start it hours late, so to go on sooner run it by hand (Actions → Release approved → Run workflow).
   The portal has WonderArk's hosting key since 28 December 2026 and may do this itself; not seen yet.

The yes covers those exact files. Editing one afterwards asks again.

Tables and columns that the same file creates don't count, except with `create table if not exists`,
because that table may be there already.

The check also looks into functions that the same migration creates and runs, and into SQL written as
text for `execute`. **It can't see what a function already in the database does.** If a migration
calls one that could change or remove stored rows, say so in the pull request, and neither merge it
nor run it on the live database before the owner has said yes.

## Getting past the Vercel sign-in

The test site and a version that isn't live yet sit behind the Vercel sign-in. The checks get in
with Vercel's **Trusted Sources**: GitHub signs a short-lived identity for each run, and the project
accepts it only from `release.yml` and `release-tests.yml` on this repository's `main` branch. No
secret is stored, and everyone else still meets the sign-in, which the checks confirm each time.
`scripts/smoke.mjs` sends the identity to this project's own Vercel addresses only, and never along a
redirect.

## The test site's branch

`test-site` is a branch that `release-test-site.yml` points at a new version when the automatic tests
run; Vercel builds it on the test database. Never commit to it. `next.config.ts` refuses to build a test site on the live database.
Trying a branch there before merging still works with `npm run deploy:test -- <branch>`, until the
next tested release replaces it.

## When something is stuck

- **A new version isn't going live.** The "Release gate" status on its commit says why. If the
  status is missing, `release.yml` didn't start at the merge: `release-start.yml` starts it when Vercel
  says that the version is built. Or run `release.yml` by hand with the commit (and the address Vercel
  gave the build, if tests come first).
- **Nothing started after a merge.** Vercel skips a merge that changes nothing the app is built
  from (docs, migrations, workflows, tests), so there is no release and nothing is wrong. Vercel
  still counts the skipped build towards its daily number, so batch small changes.
  The pipeline asks the same rule, `apps/web/vercel-ignore-build.sh`, and tells the portal.
- **The portal is down.** Vercel → the project → Deployments → the version → Promote. This skips
  the gate and leaves no change request, so it is for emergencies only.
- **Rolling back.** The portal has a hosting key for WonderArk (ARK-72, since 28 December 2026), so its
  Roll back button should work, but nobody has pressed it yet. The other way is Vercel → Deployments →
  the earlier version → Instant Rollback. Only the code goes
  back, never the database.
