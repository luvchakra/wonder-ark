# Releases: from a merge to the live site (ARK-01)

WonderArk uses the release pipeline of wonderapps.biz. Every merge to `main` goes live by itself
when its tests pass, and each one has a change request (`CHG-12`) on the WonderApps portal with
its tickets, version number, test results and history. The shared rules are in `docs/releases.md`
in the `wonder-apps` repository; this page is what is particular to WonderArk.

| Stage | What happens | Where |
|---|---|---|
| Checks | Types, lint, related unit tests, audit, database tests and build, on the pull request | `ci.yml` |
| Test site | The version is put on https://wonderark-test.vercel.app (test database, made-up data). All unit tests run, and the read-only checks in `apps/web/smoke/` run against the test site | `release.yml` |
| Final check | The same checks against the exact version Vercel has built but keeps off the live address | `release.yml` |
| Go live | The commit status "Release gate" turns green and Vercel switches https://ark.wonderapps.biz | `release.yml` |
| Live check | The same checks against the live site. Then the tickets are closed | `release.yml` |

A failure at any of these stops the change. Before "Go live" the live site is untouched.

**Browser tests don't hold a release.** The full suite runs beside each release, on a fresh
throwaway database, never on the test site: it creates accounts and flips platform-wide
settings. A failure opens the issue "Browser tests failing on a release".

## What a pull request says

- `Fixes ARK-12` closes that ticket once the change is live. `Refs ARK-12` only comments on it.
- `Founder check:` followed by steps, one per line, holds the change after its tests until the
  owner answers on the portal. Use it for prices, legal text and public claims.
- Ticket numbers only, never ticket text: the repository and its logs are public.

A database change that can lose stored data (drop, truncate, delete, rename, change of type,
`not null`) also waits for an answer. An approved change goes live at the next run of
`release-approved.yml`; GitHub can start scheduled runs hours late, so to go on sooner run it by
hand (Actions → Release approved → Run workflow).

## Database changes

Migrations are applied by hand, so run the SQL **before** merging: on the test database, then on
the live one. Add first, remove later: one release adds the new column or table, and a later
release removes the old one once nothing reads it. Both the old and the new version then work
with the database at every moment.

## Getting past the Vercel sign-in

The test site and a version that isn't live yet sit behind the Vercel sign-in. The checks get in
with Vercel's **Trusted Sources**: GitHub signs a short-lived identity for each run, and the
project accepts it only from this repository's `main` branch. No secret is stored anywhere, and
everyone else still meets the sign-in. `scripts/smoke.mjs` sends it to this project's own Vercel
addresses only.

## The test site's branch

`test-site` is a branch the pipeline points at each new version; Vercel builds it on the test
database. Never commit to it. `next.config.ts` refuses to build a test site on the live database.
Trying a branch there before merging still works with `npm run deploy:test -- <branch>`, until the
next release replaces it.

## When something is stuck

- **A new version isn't going live.** The "Release gate" status on its commit says why. If the
  status is missing, `release.yml` didn't start: run it by hand with the commit and the address
  Vercel gave the build.
- **Nothing started after a merge.** Vercel skips a merge that changes nothing the app is built
  from (docs, tests, migrations), so there is no release and nothing is wrong.
- **The portal is down.** Vercel → the project → Deployments → the version → Promote. This skips
  the gate and leaves no change request, so it is for emergencies only.
- **Rolling back.** One-click rollback on the portal needs a hosting key, which isn't set up for
  WonderArk. Use Vercel → Deployments → the earlier version → Instant Rollback. Only the code goes
  back, never the database.
