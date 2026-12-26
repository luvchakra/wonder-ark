# What runs where

Pull requests get fast checks only, so CI finishes in a minute or two and merging stays
cheap. The slow end-to-end suite runs every night instead, and before a risky merge you run
the affected specs on your own machine. Since 2026-10-16, replacing the earlier "e2e on a
labelled PR" rule.

| When | Workflow | What runs | Typical time |
|---|---|---|---|
| Pull request | `ci.yml` | One machine, side by side: typecheck · ESLint on the changed files · unit tests related to the changed files · dependency audit · the repo's own lints and script tests. Also `next build` when app code changed, and the DB/RLS scripts for a migrated area on a machine of their own. | ~2 min |
| Pull request that changes dependencies, TS/test/lint/build config or CI | `ci.yml` | As above, with **every** unit test and the **whole** lint. A CI change also runs every DB test and the build. | ~2–3 min |
| Nightly, 02:10 IST | `ci.yml` | Everything in `ci.yml`, in full, on `main`. | ~3 min |
| Manual (Actions → CI → Run workflow) | `ci.yml` | Everything in `ci.yml`, in full. | ~3 min |
| A new version on the live site | `release-tests.yml` | The read-only checks in `apps/web/smoke/` on the live site. When the owner switches automatic tests on: also every unit test, the full Playwright suite in Chromium on a fresh local stack, and the read-only checks on the test site. See `docs/ops/releases.md`. | ~2 min; ~20 min with tests |
| Nightly, 03:00 IST | `e2e-nightly.yml` | The full Playwright suite (security, multi-user, signed-out, desktop, mobile) in Chromium, the signed-out specs again in Firefox and WebKit (Safari's engine), and the signed-in specs plus every business page in WebKit at iPhone size, against a fresh build and a fresh local Supabase stack. | ~9 min (~5 min of tests) |
| Manual (Actions → Nightly E2E → Run workflow) | `e2e-nightly.yml` | The same, on any branch. The optional **specs** input takes space-separated paths relative to `apps/web`, such as `e2e/security/storage.spec.ts`. | |
| Your machine | `npm run e2e:local -- <specs>` | Chosen specs against a local production build and a fresh local stack (needs Docker). | |

## Why each piece is where it is

- **Typecheck, lint and unit tests on every PR.** They're cheap and catch most mistakes.
  `scripts/ci-affected.mjs` narrows them to what the change touches:
  - `vitest --changed <base>` runs the tests whose imports reach a changed file, so a
    change in `packages/core` still runs the `apps/web` tests that use it.
  - `scripts/lint-changed.mjs` lints the changed JS/TS files under `apps/web`, the only
    workspace with an ESLint config.
  - A change to `package.json`, the lockfile, a `tsconfig`, the vitest, ESLint, Next,
    PostCSS or Playwright config, or CI itself runs everything instead. Those can change
    any file's result, and import-following can't see that.
- **Everything in full on `main`, every night.** This catches anything the narrowing missed,
  or two changes that only break together. A red run opens or comments on the issue
  "CI failing on main". It ran at every merge until 2026-12-27; it took eight machines while
  the release was waiting for one.
- **As few machines as possible.** All the account's repositories share twenty, and waiting for
  one was often the slowest step. So the checks share one, "Stored data" also works out which
  database tests to run, and nothing runs only to list files.
- **DB/RLS tests per migrated area** (`scripts/run-db-tests.mjs`). Tenant isolation and
  license gating are non-negotiable (CLAUDE.md), and a migration's own area takes
  seconds.
- **The schema manifest, for every migration** (`scripts/test-platform-schema-manifest.mjs`).
  It fails when `schema-manifest.json` wasn't rebuilt, because the live-database check
  compares against that file.
- **The function attack test, for every migration** (`scripts/test-function-tenant-attacks.mjs`).
  It lists the functions a signed-in user can call from the database and calls each one with
  another customer's ids, so a new function is covered without anyone adding it.
- **The build when app code changed.** With its cache it takes about 50 s, and catches a broken build before it costs a Vercel deployment.
- **No E2E on PRs or at a merge.** The suite needs a whole Supabase stack, a browser and a
  build, which is minutes of setup for about 5 minutes of tests. It runs nightly, by
  hand when a change is risky, and for a release when the owner has switched its tests on.
- **A leaked-key scan of a pull request's new commits** (gitleaks, in `ci.yml`). Not of the
  whole history: old test files hold six made-up keys, checked on 2026-12-26.

## The nightly run

- **Fresh every time.** It builds the app and starts its own throwaway Supabase stack with
  the whole migration timeline (`scripts/start-local-supabase.sh`). It never uses the
  hosted project, which also serves production. `playwright.config.ts` refuses to start
  against production (`e2e/support/target.ts`), and refuses any other hosted target unless
  `E2E_REMOTE_IS_NOT_PRODUCTION=1`.
- **Repeatable.** Nothing survives from one run to the next. A run killed halfway can't
  leave data or a changed setting (such as a licence status a spec flips) behind for the
  next one. Within a run, fixtures are named with the `e2e-qa` prefix, removed before
  seeding and removed again after the last spec (`e2e/support/tenants.ts`). Real accounts
  are never listed or touched.
- **Time budget.** There is one part today. Playwright's `--global-timeout` (25 minutes)
  stops it cleanly: tests not started by then are reported as *not run*, and every report
  is still written. If the suite outgrows the budget, split it into parts using the
  "slowest spec files" table in the run summary, with the slowest files in parts of their
  own, balanced by time rather than file count.
- **Retries.** Each test gets one retry. A test that passes only on the retry is counted
  as **flaky**, not passed, and needs a root cause.
- **Results.** `scripts/e2e-summary.mjs` writes passed / failed / flaky / skipped /
  not run and the slowest spec files to the run summary. The run fails when anything
  failed or didn't run. The HTML report, traces and the app log are always uploaded as
  an artifact, kept 14 days.
- **Alerts.** A failed or flaky scheduled run opens the issue "Nightly E2E failing", or
  comments on it if it's already open.

## Rules

- A red nightly is fixed before other work merges. Find the root cause; "flaky" is not one.
- Never skip, disable or delete a test to make CI green.
- Before merging something risky (sign-in, permissions, database migrations, payments, a
  new cross-feature flow), run the affected specs. Use `npm run e2e:local -- <specs>`, or
  run Nightly E2E by hand on the branch with those specs.

## Running specs locally

```
npm run e2e:local -- e2e/security/rbac-licensing.spec.ts e2e/multi-user/http-routes.spec.ts
npm run e2e:local            # the whole suite
```

This needs Docker running and `npx playwright install chromium` once. To add the other
browsers, install `firefox webkit` too and put `E2E_BROWSERS=firefox,webkit` in front of the
command. The script:

1. Moves `apps/web/.env.local` to `apps/web/.env.before-e2e.local`.
2. Starts a fresh local stack.
3. Builds the app and serves it on :3100.
4. Runs the specs.
5. Puts your env file back and stops the stack, however the run ends.

Set `E2E_KEEP_STACK=1` to leave the stack running afterwards, and `E2E_KEEP_FIXTURES=1` to
keep the seeded accounts for debugging. To open the report afterwards, run
`npm run e2e:report -w apps/web`.
