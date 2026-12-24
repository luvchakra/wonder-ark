# Claude Code execution backlog

> **Revision 1.1 — read `05-SP0-AUDIT-AND-GREENFIELD-REVISION.md` first.** The StockPilot audit is complete and the programme is now greenfield (new repo + new Supabase project); Part C of that document lists the corrections to this file.

House rules from the existing `CLAUDE.md` still apply and are **not** superseded by this plan: one story at a time, read only the files the story touches, simplest thing that works, no speculative functionality, no new dependency without justification, tenant-isolation tests mandatory, dev Supabase project only, focused commits, typecheck + lint + tests green before moving on.

Three additions for this programme:
- **Every story names its schema.** A story may create/alter tables only in the schema it declares.
- **Every story that touches a module declares its allowed imports.** Violating the boundary lint is a failed story, not a warning.
- **No story merges without its RLS test** (tenant isolation *and*, for module tables, license gating).

Notation: `[BLOCKER]` must finish before anything downstream. Sizes are rough: S ≈ half a day, M ≈ 1–2 days, L ≈ 3–5 days of agent+review time.

---

## Epic 0 — Approvals and audit `[BLOCKER]`

| ID | Story | Size |
|---|---|---|
| `A-1` | Write `docs/adr/0001-modular-platform.md` capturing: monorepo + module packages, `core` schema, DB-backed `core.domain_events`, `business_id` as tenant for fsm/inventory/crm/gst, license-aware RLS. Patch `CLAUDE.md` and `docs/engineering-blueprint.md` §41 to match. **Human approval required before Epic 1.** | S |
| `A-2` | `SP-0` source audit of `stockpilot-ai-ops` (see `03-STOCKPILOT-MIGRATION.md` §4). Output: findings note + confirm-or-replan verdict on mechanisms M1–M4. | S |
| `A-3` | Baseline snapshot: export the current `co-founder-ai` dev DB schema + a seeded dataset, and record current test/typecheck/lint status. This is the "nothing regressed" reference for Epic 1. | S |

---

## Epic 1 — Monorepo and module framework

| ID | Story | Schema | Size |
|---|---|---|---|
| `P-1` | Convert the repo to npm workspaces: `apps/web`, `packages/core`, `packages/module-registry`. Move the existing Next.js app into `apps/web` with **zero behaviour change**. Build, lint, typecheck, tests all green. | — | M |
| `P-2` | `packages/core`: move `lib/supabase`, `lib/tenancy`, `lib/ai`, `lib/crypto`, `components/ui` into it; re-export shims so existing imports keep working during the transition. | — | M |
| `P-3` | Module manifest type + `module-registry` with all 5 modules declared (key, name, icon, nav items, route prefix, permissions, optional peers). Nav is rendered from the registry. | — | S |
| `P-4` | Import-boundary enforcement: `eslint-plugin-boundaries` (or dependency-cruiser) rules + a migration-schema lint script + CI wiring. Include a deliberately-failing fixture test proving the rule bites. | — | S |
| `P-5` | Move discovery code into `packages/module-discovery` behind the boundary rules. Still zero behaviour change vs `A-3` baseline. | — | L |

---

## Epic 2 — Core: tenancy, licensing, RBAC

| ID | Story | Schema | Size |
|---|---|---|---|
| `C-1` | `core` schema + move/mirror `accounts`, `account_members`, `businesses`, `products`, `workspaces` resolution helpers into `core`; add `core.user_business_ids()` following the exact `security definer` + `auth.uid()` pattern of the existing tenancy migration. Keep `public.*` tables in place; `core` helpers wrap them. | core | M |
| `C-2` | `core.business_settings` (gstin, state, gst_registration_type, currency, timezone, locale, fiscal_year_start), `core.user_profiles`, `core.employees`, `core.business_members`. | core | M |
| `C-3` | `core.modules`, `core.licenses`, `core.license_events`; `core.has_module(business_id, key)` and `core.has_module_write(...)` (stable, security definer, grace-period aware). Seed the 5 module rows. | core | M |
| `C-4` | License lifecycle service: activate, deactivate (30-day read-only grace), reactivate, expire; publishes `license.activated`/`license.deactivated`; idempotent per-module seed hook. | core | M |
| `C-5` | Business switcher + active-business resolution in `proxy.ts`; entitlements loaded once per request; unlicensed module routes return 404. | core | M |
| `C-6` | Licenses admin UI (account settings): the 5 modules as cards, add/remove, state, grace countdown, per-business toggles. | — | M |
| `C-7` | `core.permissions` + `core.role_permissions` + `requirePermission()`; seed the Kickserv-derived permission matrix per module, honouring the non-disableable views. | core | M |
| `C-8` | **RLS + license test harness:** reusable helpers asserting, per table, that cross-business access fails and that unlicensed read/write behave per state. Every later story reuses this. | — | M |
| `C-9` | Performance check: seed ~100k rows across a licensed module table and confirm the `tenant AND licensed` policy pattern doesn't regress plans vs plain tenant RLS. Adjust the helper (inline-ability) if it does. | — | S |

---

## Epic 3 — Core: shared domain

| ID | Story | Schema | Size |
|---|---|---|---|
| `D-1` | `core.parties`, `core.party_roles`, `core.party_contacts`, `core.party_supplier_attrs` + queries/mutations + RLS + tests. | core | M |
| `D-2` | `core.addresses` (billing/shipping/service, parent, geo) + `core.tax_identities`. | core | M |
| `D-3` | Backfill: `public.prospects` → `core.parties` (role `prospect`), `public.contacts` → `core.party_contacts`; add `party_id` to prospects; discovery reads/writes through core going forward. Idempotent, re-runnable, with a rollback note. | core+public | L |
| `D-4` | `core.item_categories`, `core.items`, `core.item_inventory_attrs`, `core.tax_rates`. | core | M |
| `D-5` | `core.number_sequences` + `core.next_number(business_id, scope)` — concurrency-safe (advisory lock or `for update`), fiscal-year aware, gap-free per GST expectations. Tests must include a concurrent-caller test. | core | M |
| `D-6` | `core.documents` + `core.document_lines`: doc_type check constraint, per-type partial indexes, line-level tax snapshot columns, `source_module`, `source_ref jsonb`, totals recomputation function. | core | L |
| `D-7` | `core.payments` + `core.payment_allocations` + balance/aging views. | core | M |
| `D-8` | `core.tags` + `core.taggings` (scopes `work`/`contact`), `core.custom_field_defs` + `core.custom_field_values` (entity + optional service-type scope), `core.attachments` (Storage-backed). | core | L |
| `D-9` | `core.domain_events` + publisher + `core.jobs`-based drain loop (cron route), retries with backoff, `no_consumer` parking, replay-on-license-activation. Include a poison-message test. | core | M |
| `D-10` | `core.audit_log` + a write helper invoked by every state transition. | core | S |

| ID | Story | Size |
|---|---|---|
| `EVENTS-01` | **Queued work runs right after the action** (owner, 2026-12-24). `publish()` schedules a drain of that business's due events once the response is sent (`drain-soon.ts`), so an issued invoice reaches the ledger in seconds. The daily drain stays as the safety net and now clears everything due within its time budget instead of 20 events. Each event is claimed before it runs, so two drains never run the same one. Work the publisher already attempts itself passes `immediate: false`. | M |

---

## Epic 4 — Inventory migration (details in `03-STOCKPILOT-MIGRATION.md`)

`06-DECISIONS-LOCKED.md` trims this epic — no data migration, StockPilot ported to Next.js in full. Epic 4 is, in full:

| ID | Story | Size |
|---|---|---|
| `SP-3a` | `inventory` schema DDL — tables + enums, column-identical to StockPilot's shape (`org_id` kept as the column name, FK repointed to `core.businesses`) | M |
| `SP-3b` | Port the procedural layer: inventory-state trigger, stock-transfer RPCs, status-transition permission enforcement, GST engine, GSTR1 invoicing logic — with tests | L |
| `SP-4` | Compat views + `INSTEAD OF` triggers for the tables that merge into `core` (`organizations`→`core.businesses`, `customers`/`suppliers`→`core.parties`, `products`→`core.items`, order/invoice/PO/return tables→`core.documents`), each with a round-trip write test | L |
| `SP-7` | Port StockPilot's Next.js port (05 §A.2): copy `src/components/ui/*` and `src/components/*` verbatim into `@cofounderai/core/ui` and `module-inventory`; copy `src/lib/*` (gst, format, product-import, spreadsheet, barcode-scan, einvoice, eway-bill) verbatim; rewrite `client.ts`/`client.server.ts`/`auth-middleware.ts`/`auth-attacher.ts`/`cron-auth.ts` against `@cofounderai/core`; rewrite `useOrg`→business-scoped session, `useAuth`→platform auth; convert the 5 `createServerFn` action files to Next.js server actions; convert the 19 `_authenticated/*.tsx` routes to `page.tsx` + client component; adopt `scripts/test-tenant-rls.mjs` as the tenant-isolation harness baseline; promote `public_api_v1` + `api-v1` lib to `core`. **Size: XL** — split into sub-stories per route group if it runs long: config/master-data routes, transactional routes, GST routes, admin/api routes | XL |
| `SP-9` | Manifest, `contract/index.ts` (`reserveStock`, `releaseStock`, `consumeStock`, `getAvailability`, `listWarehouses`, `upsertItem`), event publish/subscribe wiring | M |

---

## Epic 5 — FSM (details in `02-FSM-PRD.md`)

| ID | Story | Size |
|---|---|---|
| `F-1` | `fsm` schema DDL: settings, service types, job charge types, opportunities, jobs, events, event_assignees, time_entries, expenses, notes, signatures, recurring_templates, portal_tokens, work_requests + RLS + license gating + tenant tests. | L |
| `F-2` | Opportunities: create, list (board + table), detail, tags, custom fields, lost with reason. | L |
| `F-3` | Estimates: charge lines from `core.items` + ad-hoc, reorder, taxable, charge type, detailed/summary view, totals via `core.documents`. | L |
| `F-4` | Public estimate page + send (email via Resend, already a dependency) + sent/viewed tracking + customer approve/decline → job creation. | L |
| `F-5` | Jobs: board, detail tabs, status machine, start/stop/hold/complete/cancel/duplicate, convert back to opportunity, job number, history. | L |
| `F-6` | Scheduling: calendar day/week by technician, work/estimate/reminder events, assign/unassigned lane, drag reschedule, print work orders (bulk). | L |
| `F-7` | Field execution: `/fsm/my-day`, clock in/out, charges, expenses, notes, attachments (photo/video/PDF), signature capture, "on my way" notify. | L |
| `F-8` | Invoicing: generate on completion or on demand, edit, GST computation via `core`, public invoice page, send, mark paid/unpaid, record manual payment, partial payments, void via credit note, aging. | L |
| `F-9` | Reminders: internal reminder events with employee notification lead time; automatic customer reminders (default 48h, email + SMS, arrival window). | M |
| `F-10` | Customer Center (tokenised portal: estimates, invoices, upcoming work) + embeddable contact form → `fsm.work_requests` → opportunity. Rate-limited, no auth. | L |
| `F-11` | Messages tab on jobs reading `core.messages`, participant notification rules. | M |
| `F-12` | Reports: jobs completed, revenue by service/tag/charge type, customer balances, account aging, payments, timecards, productivity. | L |
| `F-13` | **Discovery → FSM handoff**: consume `prospect.won`, add `customer` role to the existing party (assert no duplicate party), create opportunity, backlinks both ways, replay parked events on license activation. | M |
| `F-14` | **Inventory ↔ FSM integration**: job parts reserve on schedule, consume on completion via the inventory contract; graceful non-stocked fallback when unlicensed; `stock.low` surfaced to the dispatcher. | M |
| `F-15` | FSM settings screens: service types, charge types, message templates, document settings, reminder config, numbering. | M |

---

## Epic 6 — Skeletons and convergence

| ID | Story | Size |
|---|---|---|
| `S-1` | `crm` module skeleton: package, manifest, license key, nav entry, `crm` schema with `channels`, `tickets`, `routing_rules` (structure only), placeholder screens behind the license. | M |
| `S-2` | `gst` module skeleton: package, manifest, license key, nav, adopt the migrated `gst.einvoices` / `eway_bills` tables, placeholder screens, and a stub consumer of `document.issued`. | M |
| `S-3` | `core.threads` + `core.messages` + `core.message_templates`; migrate `public.messages` / `public.conversations` onto them behind views; discovery, FSM and CRM all read one message store. | L |
| `S-4` | Promote `ai_runs`, `ai_provider_credentials`, `usage_events` to `core`; all modules bill AI usage through one path. | M |
| `S-5` | Platform dashboard assembled from module-contributed widgets via the registry. | M |

(`S-6`, the optional `public` → `discovery` schema rename, is deleted per `05-SP0-AUDIT-AND-GREENFIELD-REVISION.md` Part B.2 — there is no legacy `public` schema to rename in a greenfield build.)

---

## Epic 7 — Finance (details in `docs/FINANCE-PROGRESS.md`)

Schema: `gst` (the module key, schema and permission namespace all stay `gst`; only the
display name and URL segment are "Finance"). Allowed imports: `@cofounderai/core`, other
modules' `contract/index.ts` only.

F0–F10 are done, along with receivables, payables, reports, the dashboard and hand entry
for bills, expenses and payments. What follows is what the requirements
(`wonderark-finance-claude-code-autonomous-requirements.md`) still ask for, surveyed
section by section on 2026-09-18. Sizes assume the accounting engine underneath is
finished, which it is — most of these are screens over data that already exists.

| ID | Story | Size |
|---|---|---|
| `FIN-1` | **Finance exceptions queue** (§38). One place for what is currently scattered across three screens: unposted documents (dashboard), ITC at risk (GST ledger), filing blockers (readiness). Each exception carries what happened / why it matters / source / suggested action / owner / status, with statuses Open, In Review, Resolved, Ignored. Never show a stack trace. | M |
| `FIN-2` | **Backfill** (§41). Scan existing invoices, bills, payments and expenses when Finance is activated; propose postings, validate, preview counts, post the eligible ones and route the rest to `FIN-1`. Idempotency is already solved — every posting is keyed — so this is the scan, the preview and the routing. Must never silently duplicate history. | M |
| `FIN-3` | **Activation wizard** (§42). Sequences the ten first-run steps: business profile, accounting method, fiscal year, chart of accounts, GST profile, account mappings, opening balances, bank accounts, review, activate. Every step already exists as its own screen; nothing orders them or tracks completion. | M |
| `FIN-4` | **Finance invoice view** (§18). Invoices from canonical documents — never a second invoice master — showing accounting, payment, GST and e-invoice status as four independent statuses. | S |
| `FIN-5` | **Cash flow statement** (§28). The fourth statement; the other three are done. | S |
| `FIN-6` | **Operational reports** (§28). Sales by customer/product/service, purchase and expense summaries, inventory valuation, COGS, gross margin. | M |
| `FIN-7` | **Report drill-down** (§28: "every report must drill into underlying transactions"). The journal has it; the statements do not. | M |
| `FIN-8` | **Bank rules** (§24). Persist the categorisation that matching currently re-derives per transaction. | S |
| `FIN-9` | **Dimensions** (§29). `gst.journal_lines` already carries `party_id`, `item_id`, `location` and `project_ref`; nothing configures them or reports on them. Optional per business — never make every dimension mandatory. | M |
| `FIN-10` | **Seed data** (§52). The deterministic Finance fixture set: 2 businesses, several licence combinations, 30 invoices, 20 bills, 25 payments, 20 expenses, credit and debit notes, bank transactions, recurring entries, GSTR-2B matched/mismatched records, a locked period, a failed e-invoice and duplicate-transaction scenarios. Reuse existing customers and products rather than creating parallel masters. | M |
| `FIN-11` | **End-to-end edge cases** (§53). Most are covered as unit tests already. Not covered end to end: licence cancellation and reactivation (ADR-9 grace period), historical backfill, duplicate backfill, negative inventory. | M |
| `FIN-12` | **Explainable accounting, in reverse** (§40). Every automatic entry already records the rule and version that produced it and explains itself. Missing is the other direction: from a source document to the entries it caused. | S |
| `FIN-13` | **AI categorisation for unmatched bank lines** (§20, §39) — *only if wanted.* Deliberately not built: Finance is deterministic arithmetic and CLAUDE.md principle 4 says not to use an LLM for that. Categorising an unmatched bank line is the one genuinely fuzzy case. If built: cache by `input_hash` + `prompt_version` per principle 5, structured JSON validated with Zod per principle 6, and never auto-post a high-risk suggestion without configured approval. | S |

`FIN-1`, `FIN-2` and `FIN-3` are one cluster and are worth doing in that order: the
exceptions queue is where backfill puts what it cannot post, and the wizard is what runs
backfill.

---

## Epic 8 — Security hardening

Found by a security review on 2026-10-01; each was live on `main`. Small and independent
of every other epic, so they shipped ahead of the larger compliance work (GDPR/DPDP
tooling, tamper-evident audit chain, CSP) still to be ported from
`ccr-f797db15-owhokp`.

| ID | Story | Size |
|---|---|---|
| `SEC-1` | **Patch the critical Next.js advisory and gate CI on advisories.** `next@16.3.4` carried GHSA-vcvr-r3jv-pc5j (RCE in `next/og`); upgrade to 16.3.8 (plus the non-breaking `brace-expansion` fix) and fail CI on any high/critical advisory in production dependencies. | S |
| `SEC-2` | **Audit-log forgery.** `core.write_audit_log()` (SECURITY DEFINER, granted to `authenticated`) checked nothing, and `core.rbac_audit()` was executable by `PUBLIC` -- any signed-in user could write entries into any business's audit log as any actor. Direct calls now require membership and record the caller as actor; triggers and service-role paths unchanged. | S |
| `SEC-3` | **Constant-time secret comparison.** Ten `/api/cron/*` routes and the inbound-email webhook compared secrets with `!==`, leaking how much of a guess was right through timing. Shared `secretsEqual()`/`bearerTokenMatches()` in `@cofounderai/core/lib/timing-safe`. | S |
| `SEC-4` | **Security headers + baseline Content-Security-Policy** on every response: HSTS, `nosniff`, `X-Frame-Options`/`frame-ancestors 'none'`, Referrer-Policy, COOP, Permissions-Policy; CSP limits scripts to this origin plus Razorpay Checkout, frames/connections to Razorpay and Supabase, `object-src 'none'`, `base-uri`, `form-action`. No nonce: public pages stay static (`proxy.ts`), and a nonce policy needs every page rendered on request -- moving to one is a separate decision. | S |
| `SEC-5` | **Dependabot** for npm and GitHub Actions (weekly, minor/patch grouped). SEC-1's CI audit blocks a vulnerable production dependency; this proposes the fix. | S |
| `SEC-6` | **Tamper-evident, append-only audit log.** Per-business `seq` + SHA-256 hash chain on `core.audit_log` (every write path, via trigger), `core.verify_audit_chain()`; UPDATE/DELETE/TRUNCATE refused for every role including service_role; 8-year retention purge is the only sanctioned delete; the trail outlives a deleted business (FK dropped, `business.deleted` recorded). | S |
| `SEC-7` | **Void-only payments.** Recorded payments and allocations were member-editable and deletable; now immutable (only `notes` editable), never deleted (except with their whole business), and corrected only by `core.void_payment()`: `payments.void` (owner/admin/accountant), maker-checker, a reason, the documents it settled reopened, a full audit before-image, and a `payment.voided` event on which Finance reverses the settlement entries. Void action on the Service invoice screen. | S |
| `SEC-8` | **Social sign-in, and an open redirect after it.** `/auth/callback` appended `?next=` to the origin, so `next=@evil.example` sent a freshly signed-in user to `evil.example`; `next` is now accepted only as an on-site path (`lib/safe-redirect.ts`). Microsoft (`azure`, `email` scope) and LinkedIn (`linkedin_oidc`) join Google, each shown only when enabled in Supabase; provider allowlisted server-side; CSP `form-action` admits their hosts; a first-time OAuth user with no business lands on onboarding. | S |

---

## Epic 9 — Privacy (GDPR / DPDP)

Data-principal rights and opt-outs, ported from `ccr-f797db15-owhokp` onto the current
platform. Personal data is stored in Supabase `ap-south-1` (Mumbai).

| ID | Story | Size |
|---|---|---|
| `PRIV-1` | **Outreach opt-out, one click.** Discovery's prospect and investor email had no way to say "stop" and nothing stopped the next send. `core.communication_suppressions` (per business, SHA-256 of the address only, insert-only); every outreach send checks it and refuses with a recorded reason; mail carries RFC 8058 `List-Unsubscribe`/`List-Unsubscribe-Post` headers and a footer link to `/api/unsubscribe` (signed token: business + address hash; GET confirms, POST records). | S |
| `PRIV-2` | **Download my data.** Self-service personal-data export (DPDP s.11; GDPR Art. 15/20) on Settings → Profile: sign-in identity, profile, memberships, employee records and audit actions attributed to the user, as JSON, for the session user only. Business records stay with each module's own export. Privacy policy points to it; other rights stay by email to the grievance officer. | S |

---

## Definition of done (per story)

1. Migration files are in the single platform timeline and are reversible or explicitly documented as irreversible.
2. RLS on, tenant-isolation test written, license-gating test written where applicable.
3. Import boundaries respected; no cross-module internal imports.
4. No new entity that duplicates a concept already owned in the ownership map (`00-MASTER-PLAN.md` §5).
5. Typecheck, lint, tests green; focused commit; no unrelated refactors.
6. If the story revealed that this plan is wrong, the plan is updated in the same commit — the docs are the contract, and a silently-outdated contract is worse than no contract.

---

## Suggested kickoff prompt for Claude Code

> Read `docs/plan/00-MASTER-PLAN.md` §§1–7 and `docs/plan/04-CLAUDE-CODE-BACKLOG.md`. Do not write any application code yet. Execute story `A-1` only: write the ADR, and prepare (but do not commit) the proposed patches to `CLAUDE.md` and `docs/engineering-blueprint.md` §41. Report back with the ADR and the diffs for approval.
