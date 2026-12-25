# E2E Test Plan

Status: adopted 2026-10-01. Extends, rather than replaces, [TESTING_STRATEGY.md](TESTING_STRATEGY.md)
(DB/RLS scripts, vitest) and [e2e-playwright.md](e2e-playwright.md) (the critical-path smoke
suite). Inventory of what is under test: [E2E_TEST_INVENTORY.md](E2E_TEST_INVENTORY.md).

## 1. Layers, and what each one proves

| Layer | Tool | Runs against | Proves |
|---|---|---|---|
| Unit | vitest (each package) | nothing external | business logic, prompt construction, middleware routing, AI output validation |
| DB / RLS | `npm run test:db` (`scripts/test-*.mjs`) | throwaway local Postgres with every migration applied | tenant AND licence RLS per table, procedural SQL, workflows; `test-views-security-invoker.mjs` guards views |
| API security | Playwright `security` project | **dev** Supabase via PostgREST/Storage with real user JWTs | cross-tenant isolation over *every* exposed relation, RBAC, privilege escalation, licence lifecycle, storage isolation -- with the UI bypassed entirely |
| HTTP routes | Playwright `multi-user` project (`http-routes.spec.ts`) | the running app | cron/webhook/billing/export/v1/portal handlers refuse what they must |
| Browser journeys | Playwright `multi-user`, `desktop`, `mobile`, `unauthenticated` | the running app + dev Supabase | real login per role, URL/ID tampering, licence routing, platform-admin refusal, module smoke + flows, a11y, responsive, hostile input |

Anything a lower layer can prove is proved there; E2E repeats only what needs the whole stack.

## 2. Test data (deterministic, self-cleaning)

`apps/web/e2e/support/tenants.ts`, run by the `tenants` setup project and removed by
`tenants-teardown` after every dependent project, pass or fail:

| Identity | Business | Role |
|---|---|---|
| `ownerA` | Tenant A "Acme Home Security QA" (all 5 modules) and A2 "e2e-qa Discovery Only" (Discovery only) | owner |
| `adminA`, `viewerA`, `invMgrA` | Tenant A | admin, viewer, inventory_manager |
| `ownerB` | Tenant B "e2e-qa Tenant B" (all 5 modules, separate account) | owner |
| `outsider` | none | -- |
| `platformAdmin` | none | platform administrator (`platform.admins`) |

- Users are created with the admin API (pre-confirmed, no email sent); businesses, owner
  memberships and tenant B's records are written through each user's **own RLS session** --
  the app's real write path. Extra members are inserted with the service role because RLS
  correctly refuses direct member inserts (asserted separately).
- Every identity is `e2e-qa-*@e2e.wonderark.test`; teardown finds accounts by the `e2e-qa-`
  name prefix and never reads or lists any real user.
- `E2E_ALLOW_FIXTURES=1` is required -- the explicit "this project is safe to seed" switch.
  **Never point the suite at production.**
- ADM-MOD closes a module to every business, so it runs alone, after every other project; if
  one of them fails it is reported as not run. To run it by itself:
  `npm run e2e:local -- e2e/platform/module-switches.spec.ts`.
- Tests do not depend on each other's order except inside files that declare
  `describe.configure({ mode: "serial" })` for state they share on purpose.

## 3. Scenario catalogue (IDs used in results/defects)

| ID | File | Scenario |
|---|---|---|
| SEC-TI-01 | `security/tenant-isolation.spec.ts` | 5 users × every business/workspace-scoped relation PostgREST exposes: no foreign tenant id visible |
| SEC-TI-02 | same | anon role reads nothing tenant-scoped |
| SEC-TI-03 | same | object-id substitution against B's party/item/document/offering/prospect/job: read, update, delete, forged insert, re-pointing A's row, `or`/`in`/`ilike` filter widening |
| SEC-TI-04 | same | tenant RPCs (`has_permission`, `effective_permissions`, `my_business_access`, `next_number`) refuse B |
| SEC-RBAC | `security/rbac-licensing.spec.ts` | viewer read-only; inventory manager outside its modules; admin positive control |
| SEC-ESC | same | self-promotion, granting permissions, minting roles, adding members, self-licensing, self-made platform admin |
| SEC-LIC | same | full-permission owner refused an unlicensed module; ADR-9 grace (read-only) → expired (denied, rows kept) → reactivated |
| SEC-STO | `security/storage.spec.ts` | cross-tenant download / signed URL / list / upload / overwrite / delete; signed-URL binding and expiry; logo bucket |
| SEC-HTTP-01..05 | `multi-user/http-routes.spec.ts` | 10 cron routes; 7 webhooks (unsigned/forged/replayed); billing (anon, forged client "success"); exports (anon, slug substitution, viewer, unlicensed, unknown job); v1 API keys; guessed portal tokens |
| ARK-04 jobs | `multi-user/scheduled-jobs.spec.ts`, `multi-user/scheduled-jobs-outbound.spec.ts` | the scheduled jobs do their due work, leave the rest alone and repeat nothing on a second run; mail and Meta are stand-ins |
| ARK-04 messages | `multi-user/incoming-messages.spec.ts` | signed WhatsApp, Messenger, Instagram comment and emailed replies stored once, for the right business |
| AUTH-01..04 | `multi-user/cross-tenant-ui.spec.ts` | wrong password; session persistence + logout; tampered cookie; anonymous deep links |
| SEC-UI-01..04 | same | B's URLs and B's ids under A's slug show nothing of B; switcher; no-business user |
| SEC-LIC-UI, SEC-RBAC-UI | same | not-licensed page for A2's other modules; viewer has no invite/role controls |
| SEC-PLAT | same | non-admin redirected from all 23 platform pages; aal2 (self-enrolled TOTP) non-admin still sees no platform data |
| ADM-01, ADM-02 | `platform/pages.spec.ts` | every page in the admin menu opens cleanly on desktop and Pixel 7; a returning admin needs a current two-factor code |
| ADM-03, ADM-04 | `platform/sign-out.spec.ts` | Sign out lands on the sign-in page from a page left open across a deployment, or after signing out in another tab (ARK-44) |
| ADM-PLAN | `platform/plans.spec.ts` | create, edit and fill a plan (modules, limit, price); what a customer then sees |
| ADM-BILL-01..03 | `platform/billing.spec.ts` | billing and lifecycle settings; provider keys never shown again; find and cancel a subscription |
| ADM-AI-01..02 | `platform/ai.spec.ts` | AI routing policy saved, shown and audited; one AI feature switched off and on |
| ADM-FB | `platform/feedback.spec.ts` | feedback sent from the top bar on a phone-sized screen, read in the portal, then turned off for everyone and back on |
| ADM-BRAND | `platform/branding.publish.spec.ts` | a new name, logo, icon and colours published in the portal, then seen on the landing page, sign-in, the app, a guide, the manifest and the icon; put back afterwards |
| ADM-MOD | `platform/module-switches.spec.ts` | a module in maintenance, read-only and available again, seen by a customer |
| A11Y/RESP | `multi-user/quality.spec.ts` | 12 screens × 1440×900, 1280×800, 390×844: one h1, labelled controls, named buttons/links, img alt, no horizontal scroll, no console errors / page errors / 5xx |
| INPUT | same | script/SQL/emoji/Unicode/formula/multiline names render as text; CSV export escaping + formula neutralisation; blank names refused (DEF-010) |
| LOGO | same | upload; wrong type and >2MB refused by the server |
| (existing) | `authenticated/*`, `unauthenticated/*` | module smoke on desktop + Pixel 7, Discovery/Marketing/Funding mutation flows, exports, RBAC, billing, branding, help |

## 4. Running it

```bash
# once: apps/web/.env.local holds the DEV project's URL, publishable key, service-role key
npm run build                 # repo root (or use `next dev` instead of a build)
cd apps/web && npx next start -p 3100 &
E2E_ALLOW_FIXTURES=1 E2E_SELF_PROVISION=1 E2E_TEST_BUSINESS_SLUG=acme-home-security-qa \
E2E_ALLOW_MUTATIONS=1 PLAYWRIGHT_BASE_URL=http://localhost:3100 \
npx playwright test --project=security --project=multi-user \
  --project=unauthenticated --project=desktop --project=mobile
```

- `E2E_KEEP_FIXTURES=1` skips teardown when debugging by hand.
- `E2E_BROWSERS=firefox,webkit` adds the unauthenticated smoke on those engines (needs
  `npx playwright install firefox webkit`). The nightly run sets it (ARK-08). With `webkit`,
  the signed-in specs also run at iPhone size (`iphone`), with every business page checked in
  `e2e/iphone/screens.spec.ts` and the key screens in `iphone-screens` (ARK-40).
- `PLAYWRIGHT_CHROMIUM_PATH` points at a pre-installed Chromium when the pinned revision
  can't be downloaded (as in the cloud sandbox this suite was built in).

CI: `.github/workflows/e2e-nightly.yml` runs the whole suite nightly (03:00 IST) and by hand
(Actions -> Nightly E2E -> Run workflow, on any branch, optionally limited to some spec
files); pull requests and merges to `main` never run it ([what-runs-where.md](what-runs-where.md)).
Its backend is the one wonder-creator uses: a throwaway local Supabase stack started on the
runner with the whole migration timeline (`scripts/start-local-supabase.sh`) -- real Auth,
PostgREST and Storage, no secrets, never the hosted project (`playwright.config.ts` refuses
production outright, `e2e/support/target.ts`). Because that database is disposable, the job
sets `E2E_ALLOW_FIXTURES=1` itself. One retry; a test that passes only on it is reported as
flaky. The HTML report, traces and the app log are always uploaded, and a failed or flaky
nightly opens (or comments on) one issue.

The same run works locally (Docker required): `npm run e2e:local -- <spec files>`
(`scripts/e2e-local.sh`) moves `apps/web/.env.local` aside, starts a fresh stack, builds and
starts the app on :3100, runs the specs, and puts everything back. Anything the
environment can't support (no service-role key, or the switch unset) reports BLOCKED --
listed, not run -- instead of failing (`apps/web/playwright.config.ts`).

## 5. Evidence and flake policy

- `trace: retain-on-failure`, `screenshot: only-on-failure`, `video: retain-on-failure` --
  nothing is kept for passing tests.
- `watchForErrors()` fails a browser test on uncaught exceptions, console errors (other than
  the 4xx a test provokes on purpose) and any 5xx response -- a page that renders while
  throwing underneath is not a pass.
- No fixed sleeps for synchronisation: waits are on URL, element state, load state or the
  server's own response. The two deliberate waits are a signed URL's own 2 s lifetime and
  nothing else.
- A test that cannot honestly pass yet is `test.fixme` with a defect id -- reported as
  skipped, never as passed.
