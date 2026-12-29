# WonderArk Platform Administration Portal — P0/P1 Requirements & Implementation Backlog

## 1. Purpose

Build a **Platform Administration Portal** for WonderArk that operates at:

```text
https://<base-url>/platform
```

This is **not** a business/customer administration screen.

It is the control plane for the WonderArk SaaS platform itself.

A new privileged role is required:

```text
SUPERADMIN
```

The Platform Administration Portal must allow authorized WonderArk platform operators to configure capabilities that can affect **all WonderArk customers/businesses**.

The portal must therefore be designed as a high-risk administrative control plane with:

- strict authorization
- auditability
- configuration versioning
- impact visibility
- safe defaults
- rollback where practical
- explicit confirmation for global changes
- separation from ordinary customer/business administration

---

# 2. Product Vision

The Platform Admin should be able to answer:

> "How is WonderArk configured globally, what can customers use, what does each subscription include, which AI/providers are available, what does the platform look like, and what changes will affect customers?"

Core model:

```text
WonderArk Platform
        │
        ├── Global Branding
        ├── Subscription Plans
        ├── Feature Entitlements
        ├── Usage Limits
        ├── Module Availability
        ├── AI Providers / Keys
        ├── Country / Compliance Packs
        ├── System Policies
        ├── Notifications
        ├── Integrations
        ├── Security Policies
        ├── Platform Operations
        └── Audit / Change Management
```

---

# 3. Critical Architecture Principle

The Platform Admin Portal is a **control plane**, not a tenant.

It must not be implemented as a normal customer/business account with elevated UI permissions.

Recommended separation:

```text
apps/web
   │
   ├── Customer Application
   │
   └── /platform
         │
         ├── Platform Admin UI
         ├── Platform RBAC
         ├── Platform Configuration
         ├── Platform Audit
         └── Platform Operations
```

Platform configuration should be owned by a platform-level schema/domain, not by:

```text
core.business
```

or any customer-owned module schema.

Recommended conceptual schemas:

```text
core
platform
discovery
inventory
fsm
crm
gst/compliance
```

Platform configuration belongs in:

```text
platform.*
```

where practical.

---

# 4. Platform URL

Primary route:

```text
<base_url>/platform
```

Suggested routes:

```text
/platform
/platform/dashboard
/platform/branding
/platform/plans
/platform/entitlements
/platform/limits
/platform/modules
/platform/ai
/platform/countries
/platform/integrations
/platform/notifications
/platform/security
/platform/policies
/platform/operations
/platform/audit
/platform/settings
```

The portal must not be exposed through normal customer navigation.

---

# 5. SUPERADMIN Role

## PLATFORM-P0-01.1 — Create SUPERADMIN Role

Create a platform-level:

```text
SUPERADMIN
```

This role is distinct from customer/business roles.

Do not make:

```text
business_admin
owner
manager
```

equivalent to SUPERADMIN.

## PLATFORM-P0-01.2 — Platform Authorization

Every `/platform/*` route and every platform mutation must independently verify:

```text
authenticated user
AND
platform-level authorization
```

Never rely only on hiding navigation.

Never rely only on a layout either (2026-11-21): a layout's redirect does not stop its page from rendering, and the rendered page went out in the redirect's body to a signed-in non-admin. The request proxy now refuses `/platform` before anything renders (`platformGateRedirect()`: not a SUPERADMIN → `/dashboard`; no second factor → `/platform/mfa`), and the dashboard's and health page's service-role reads check `requireSuperadmin()` themselves.

## PLATFORM-P0-01.3 — Platform Session Context

When a SUPERADMIN enters the portal, the UI must clearly indicate:

```text
Platform Administration
SUPERADMIN
```

This reduces the chance of confusing platform-wide actions with business-level actions.

## PLATFORM-P0-01.4 — No Tenant Context Required

Platform administration must operate independently of the currently selected customer business.

---

# 6. Platform Dashboard

## PLATFORM-P0-02.1 — Platform Overview

Dashboard should show:

```text
Businesses
Active Users
Active Subscriptions
MRR / ARR
Licensed Modules
AI Usage
API Usage
System Health
Open Platform Issues
Recent Configuration Changes
```

Do not expose sensitive customer data unnecessarily.

## PLATFORM-P0-02.2 — Platform Configuration Health

Show:

```text
AI providers configured
Payment provider configured
Email configured
WhatsApp providers configured
Country packs enabled
Subscription plans active
Feature flags active
```

## PLATFORM-P0-02.3 — Recent Global Changes

Example:

```text
Pricing Plan Pro updated
Discovery feature enabled for Max
Gemini provider key rotated
Maintenance banner published
```

---

# 7. Branding & Look and Feel

## PLATFORM-P0-03.1 — WonderArk Branding

Configure:

```text
Platform Name
Logo
Favicon
Primary Brand
Secondary Brand
Accent Color
Login Branding
Email Branding
Footer
Support Contact
```

## PLATFORM-P0-03.2 — Global Design Tokens

Configure platform-wide design tokens where appropriate:

```text
primary color
accent color
border radius
button style
font family
spacing density
```

Do not allow arbitrary CSS injection through the admin UI.

## PLATFORM-P0-03.3 — Platform Login Branding

Configure:

```text
logo
headline
support text
background treatment
legal links
```

## PLATFORM-P0-03.4 — Customer-Facing Branding Scope

Clearly distinguish:

```text
WonderArk Platform Branding
```

from future:

```text
Business-level branding
```

Business administrators must not be able to change WonderArk's global brand.

## PLATFORM-P0-03.5 — Preview Before Publish

Provide:

```text
Edit
Preview
Publish
```

Global branding changes should not become active merely because a field was edited.

---

# 8. Subscription / Pricing Plans

## PLATFORM-P0-04.1 — Plan Management

Initial plans:

```text
Free
Pro
Max
```

Plan configuration:

```text
name
description
price
billing interval
currency
status
display order
marketing visibility
```

## PLATFORM-P0-04.2 — Plan Entitlements

Each plan must support configurable feature entitlements.

Example:

```text
Discovery
✓ enabled
maximum offerings = 3
maximum active opportunities = 100

CRM
✓ enabled
maximum users = 5

Inventory
✓ enabled

FSM
✗ disabled
```

## PLATFORM-P0-04.3 — Module Entitlements

Configure which modules each plan includes:

```text
Discovery
Inventory
FSM
CRM
Compliance
```

## PLATFORM-P0-04.4 — Feature-Level Entitlements

Go beyond module-level licensing.

Example:

```text
Discovery:
AI Research
Website Understanding
Continuous Discovery
Advanced Signals

CRM:
WhatsApp
Social Inbox
Review Recovery
AI Relationship Intelligence

Compliance:
India GST
E-Invoicing
E-Way Bill
Advanced Reconciliation
```

## PLATFORM-P0-04.5 — Quantity Limits

Configurable limits:

```text
businesses
users
business offerings
products
contacts
prospects
opportunities
AI runs
AI credits
WhatsApp conversations
storage
API calls
automation runs
```

Limits must be data-driven.

## PLATFORM-P0-04.6 — Unlimited Support

Support:

```text
numeric limit
unlimited
disabled
```

Do not represent unlimited as an arbitrary huge number.

## PLATFORM-P0-04.7 — Plan Lifecycle

Support:

```text
Draft
Active
Deprecated
Archived
```

Do not delete plans that have historical subscribers.

---

# 9. Entitlement Engine

## PLATFORM-P0-05.1 — Central Entitlement Service

Create one authoritative service:

```text
hasFeature(business, feature)
hasModule(business, module)
getLimit(business, resource)
canConsume(business, resource, quantity)
```

All customer modules must use this service.

## PLATFORM-P0-05.2 — Entitlement Precedence

Recommended:

```text
Platform Global
      ↓
Plan
      ↓
Business Override
      ↓
User Permission
```

However, a business override must never exceed platform safety/security restrictions unless explicitly allowed by platform policy.

## PLATFORM-P0-05.3 — Entitlement Evaluation

Every entitlement decision should return:

```text
allowed
reason
source
limit
usage
remaining
```

Example:

```text
Allowed: false
Reason: Pro plan allows 5 businesses
Usage: 5
Remaining: 0
Source: Pro plan
```

## PLATFORM-P0-05.4 — Existing Licensing Integration

Integrate with the existing WonderArk licensing model rather than creating a competing licensing system.

---

# 10. Usage & Limits

## PLATFORM-P0-06.1 — Usage Counters

Track configurable usage dimensions.

## PLATFORM-P0-06.2 — Usage Dashboard

Show:

```text
Current Usage
Plan Limit
Remaining
Projected Usage
```

## PLATFORM-P0-06.3 — Limit Enforcement

Enforce limits server-side.

UI-only restrictions are not sufficient.

## PLATFORM-P0-06.4 — Graceful Limit UX

Example:

```text
You've reached your Pro plan limit of 100 active opportunities.

[Upgrade]
[View Usage]
```

## PLATFORM-P0-06.5 — Soft vs Hard Limits

Support:

```text
Soft Limit
Hard Limit
Warning Threshold
```

---

# 11. Module Administration

## PLATFORM-P0-07.1 — Module Registry

Manage:

```text
Discovery
Inventory
FSM
CRM
Compliance
```

Each module:

```text
enabled
visible
licensed
minimum_plan
status
version
```

## PLATFORM-P0-07.2 — Platform-Wide Module Kill Switch

Allow authorized platform operators to disable a module globally.

This is a dangerous operation and must require:

```text
reason
impact confirmation
explicit confirmation
audit record
```

## PLATFORM-P0-07.3 — Module Maintenance Mode

Set:

```text
Available
Read-only
Maintenance
Disabled
```

with optional customer-facing message.

---

# 12. Feature Flags

## PLATFORM-P0-08.1 — Global Feature Flags

Create platform-level flags:

```text
feature_key
description
enabled
effective_from
effective_to
```

## PLATFORM-P0-08.2 — Feature Flag Scope

Support:

```text
Global
Plan
Module
Country
```

Business/user-level targeting can be P1.

## PLATFORM-P0-08.3 — Kill Switches

Use flags for emergency disabling of:

- AI research
- outbound messaging
- WhatsApp integration
- government submission
- expensive external APIs
- new experimental features

## PLATFORM-P0-08.4 — Feature Flag Audit

Every change must record:

```text
who
what
old value
new value
reason
timestamp
```

---

# 13. Internal AI Provider & Keys

This is a major platform capability.

## PLATFORM-P0-09.1 — Internal AI Provider Registry

Support:

```text
OpenAI
Anthropic
Google Gemini
Other future providers
```

Configuration:

```text
provider
enabled
models
default model
fallback model
rate limits
cost controls
```

## PLATFORM-P0-09.2 — Secure API Key Storage

Keys must be stored using secure secret handling.

Never:

- expose full keys in UI
- log keys
- return keys to browser clients
- store them in ordinary configuration tables as plaintext

UI should show:

```text
Configured
••••••••abcd
```

## PLATFORM-P0-09.3 — Provider Routing

Configure:

```text
default provider
default model
module-specific provider
fallback provider
```

Example:

```text
Discovery → Gemini
CRM → OpenAI
Compliance → OpenAI
```

AI calls follow this since 2026-12-24 (ARK-34, `packages/core/src/ai/platform-credential.ts`):

- It covers calls on the platform's own keys. A business's own connected key always wins.
- Order: the module's provider, the default, the fallback. One that is off or has no key is
  passed over. If none is usable, the fixed order applies (Anthropic, OpenAI, Google).
- The fallback is chosen before a call. A call that fails is not retried elsewhere.
- The default model applies only on the default provider, to every call there, except web
  research when that model can't search. It must be a model WonderArk has a price for.
- Only Discovery and CRM have AI features, so only they can have a provider of their own.

## PLATFORM-P0-09.4 — AI Feature Policies

Configure:

```text
AI enabled
allowed providers
allowed models
maximum tokens
maximum run cost
daily platform budget
```

## PLATFORM-P0-09.5 — AI Usage

Track:

```text
provider
model
module
business
run
tokens
estimated cost
status
```

Do not expose secret credentials.

---

# 14. AI Safety / Cost Controls

## PLATFORM-P0-10.1 — Platform AI Budget

Configure:

```text
daily budget
monthly budget
per-business budget
per-feature budget
```

## PLATFORM-P0-10.2 — AI Circuit Breaker

If configured threshold is exceeded:

```text
Pause AI
```

and notify SUPERADMIN.

## PLATFORM-P0-10.3 — Provider Failure Fallback

Allow:

```text
Primary
→ Fallback
→ Fail gracefully
```

## PLATFORM-P0-10.4 — AI Feature Kill Switch

Disable a specific AI feature globally without disabling the entire module.

---

# 15. Global Email / Notification Configuration

## PLATFORM-P0-11.1 — Email Provider

Configure:

```text
provider
from name
from email
reply-to
```

## PLATFORM-P0-11.2 — System Email Templates

Manage templates for:

- welcome
- verification
- password/security events
- subscription
- usage limits
- compliance reminders
- system announcements

## PLATFORM-P0-11.3 — Notification Policies

Configure platform defaults for:

```text
email
in-app
push
```

---

# 16. Global Integrations

## PLATFORM-P0-12.1 — Integration Registry

Central list:

```text
AI
Email
WhatsApp
Payments
Government
Analytics
Storage
```

## PLATFORM-P0-12.2 — Integration Status

Show:

```text
Connected
Disconnected
Error
Needs Reauthorization
Disabled
```

## PLATFORM-P0-12.3 — Integration Kill Switch

Allow emergency disabling.

## PLATFORM-P0-12.4 — Credential Separation

Customer-owned credentials and WonderArk-owned platform credentials must be separate.

---

# 17. Country / Compliance Pack Administration

## PLATFORM-P0-13.1 — Country Registry

Manage:

```text
India
EU/member states
US
Canada
Singapore
UAE
Saudi Arabia
Australia
New Zealand
Malaysia
etc.
```

## PLATFORM-P0-13.2 — Compliance Pack Availability

Configure:

```text
country
regime
enabled
supported features
version
```

## PLATFORM-P0-13.3 — Rule Version

Country rules must have:

```text
version
effective_from
effective_to
source
status
```

## PLATFORM-P0-13.4 — Compliance Feature Flags

Example:

```text
India
GST = enabled
E-Invoice = enabled
E-Way Bill = enabled
IMS = enabled
```

---

# 18. Platform Policies

## PLATFORM-P0-14.1 — Global System Policies

Central configuration for:

```text
session duration
password policy
file size limits
API rate limits
default timezone
default currency
data retention defaults
audit retention
```

Country-specific/legal rules must not be incorrectly overridden by generic platform settings.

## PLATFORM-P0-14.2 — Data Retention Policy

Configure platform-level defaults.

Country/regulatory-specific retention must take precedence where applicable.

## PLATFORM-P0-14.3 — Rate Limits

Configure:

```text
API
AI
webhooks
imports
exports
automation
```

---

# 19. Global Announcements / Maintenance

## PLATFORM-P0-15.1 — Announcement Manager

Publish:

```text
Information
Warning
Maintenance
Critical
```

## PLATFORM-P0-15.2 — Audience

P0:

```text
All Customers
All Users
Specific Plan
Specific Country
```

## PLATFORM-P0-15.3 — Scheduled Announcement

Support:

```text
publish_at
expire_at
```

## PLATFORM-P0-15.4 — Maintenance Mode

Configure:

```text
start
end
message
affected modules
```

---

# 20. Platform Audit

## PLATFORM-P0-16.1 — Immutable Platform Audit Log

Every platform mutation must capture:

```text
actor
action
resource
resource_id
old_value
new_value
timestamp
IP/device metadata where appropriate
reason
```

## PLATFORM-P0-16.2 — High-Risk Action Audit

Mandatory audit for:

- plan changes
- entitlement changes
- global disable
- AI key changes
- security policy changes
- integrations
- compliance rule changes
- data retention
- impersonation
- maintenance mode

## PLATFORM-P0-16.3 — Audit Search

Filters:

```text
date
actor
resource
action
severity
```

## PLATFORM-P0-16.4 — Configuration History

Allow administrators to inspect previous versions.

---

# 21. Safe Global Change Workflow

Any high-impact change should follow:

```text
Edit
 ↓
Validate
 ↓
Show Impact
 ↓
Confirm
 ↓
Publish
 ↓
Audit
```

Example:

```text
You're enabling Advanced Discovery for Pro.

Estimated impact:
2,840 active businesses
+ estimated AI usage
+ potential storage usage

[Cancel]
[Confirm & Publish]
```

---

# 22. Configuration Versioning

## PLATFORM-P0-17.1 — Version Configuration

Important platform configuration should have versions.

Examples:

```text
Plan Pro v3
AI Routing v5
Branding v7
India GST Pack v12
```

## PLATFORM-P0-17.2 — Draft vs Published

Support:

```text
Draft
Published
Archived
```

## PLATFORM-P0-17.3 — Rollback

Where technically safe:

```text
View Version
Restore
```

Rollback itself must be audited.

---

# 23. Platform Settings Import/Export

## PLATFORM-P1-01.1 — Configuration Export

Export non-secret configuration.

## PLATFORM-P1-01.2 — Configuration Import

Import validated configuration into another environment.

## PLATFORM-P1-01.3 — Secret Exclusion

Never export:

- API keys
- passwords
- OAuth secrets
- private credentials

---

# 24. Business-Level Exceptions

## PLATFORM-P1-02.1 — Business Override

Allow SUPERADMIN to grant exceptions:

```text
Business A
Plan: Pro
Temporary Discovery limit: 500
Expires: 30 days
Reason: Enterprise pilot
```

## PLATFORM-P1-02.2 — Temporary Entitlement

Every override must have:

```text
reason
created_by
start
expiry
```

## PLATFORM-P1-02.3 — Override Audit

All overrides audited.

---

# 25. Customer Support Tools

## PLATFORM-P1-03.1 — Customer Search

Search by:

```text
business name
business ID
admin email
subscription
country
status
```

Avoid exposing unnecessary sensitive information.

## PLATFORM-P1-03.2 — Customer Configuration View

Show:

```text
Plan
Entitlements
Usage
Enabled modules
Country
Integrations
AI usage
Recent errors
```

## PLATFORM-P1-03.3 — Safe Impersonation

If implemented, require:

```text
SUPERADMIN
explicit reason
time-limited session
prominent "Impersonating" banner
full audit
```

Do not permit privileged operations while impersonating unless explicitly designed and separately authorized.

---

# 26. Subscription Lifecycle

## PLATFORM-P1-04.1 — Plan Change Rules

Configure:

```text
upgrade
downgrade
proration policy
effective date
```

## PLATFORM-P1-04.2 — Trial Configuration

Configure:

```text
trial duration
eligible plans
trial entitlements
```

## PLATFORM-P1-04.3 — Grace Period

Configure:

```text
payment grace
feature grace
data retention after cancellation
```

## PLATFORM-P1-04.4 — Cancellation Behavior

Must align with existing WonderArk rule:

```text
cancel
→ grace period
→ locked
```

Never automatically delete customer data merely because a subscription ends.

---

# 27. Platform Billing Configuration

## PLATFORM-P1-05.1 — Currency

Configure supported currencies.

## PLATFORM-P1-05.2 — Billing Provider

Configure provider and environment.

## PLATFORM-P1-05.3 — Tax on Subscription Billing

Support platform subscription tax configuration separately from customer Compliance tax.

Do not mix:

```text
WonderArk's subscription tax
```

with:

```text
Customer's business tax compliance
```

## PLATFORM-P1-05.4 — Price Versioning

Historical subscriptions must retain the price/plan version under which they were created.

---

# 28. Platform API Administration

## PLATFORM-P1-06.1 — API Policy

Configure:

```text
rate limits
burst limits
payload limits
```

## PLATFORM-P1-06.2 — API Key Management

Platform-level service/API keys where required.

## PLATFORM-P1-06.3 — Webhook Policies

Configure:

```text
retry count
timeout
signature policy
```

## PLATFORM-P1-06.4 — API Usage Dashboard

Show aggregate platform usage.

---

# 29. Observability & Operations

## PLATFORM-P1-07.1 — System Health

Show:

```text
Database
AI providers
Email
WhatsApp
Storage
Queues
External integrations
```

## PLATFORM-P1-07.2 — Error Rate

Aggregate:

```text
API errors
AI failures
webhook failures
integration failures
```

## PLATFORM-P1-07.3 — Queue Health

Where asynchronous workers exist:

```text
queued
processing
failed
dead-letter
```

## PLATFORM-P1-07.4 — Operational Alerts

Notify platform operators when critical thresholds are exceeded.

Crashes (HUB-03, 2026-12-24): an uncaught error on the live site is recorded in
`platform.ops_alerts` and emailed at once from the platform's own mailbox, one email per
distinct crash until it has been quiet for 7 days (`packages/core/src/admin/crash-alerts.ts`).
The alert never holds the error's message or the visited URL, since both can contain customer
data. A page left open while the app was updated reloads itself once instead (2026-12-26).
`/platform/test-crash` (superadmin only) crashes on purpose to prove the path. Not
covered: a crash while the database is unreachable, because the mailbox's settings are there.

---

# 30. Release Management

## PLATFORM-P1-08.1 — Platform Version

Show:

```text
WonderArk version
build
deployment
environment
```

## PLATFORM-P1-08.2 — Feature Rollout

Support staged rollout:

```text
Internal
Pilot
Selected Plans
All Customers
```

## PLATFORM-P1-08.3 — Rollback Flag

Allow feature disable without necessarily reverting application code.

---

# 31. Legal / Policy Configuration

## PLATFORM-P1-09.1 — Terms & Privacy Version

Configure active versions.

## PLATFORM-P1-09.2 — Cookie / Consent Configuration

Where applicable.

## PLATFORM-P1-09.3 — Legal Link Management

Configure:

```text
Terms
Privacy
Cookie Policy
DPA
Support
```

## PLATFORM-P1-09.4 — Policy Acceptance Tracking

Track accepted policy version where required.

---

# 32. Platform Security Controls

## PLATFORM-P0-18.1 — MFA Required for SUPERADMIN

SUPERADMIN accounts must require strong authentication.

## PLATFORM-P0-18.2 — Reauthentication for High-Risk Actions

Require recent authentication for actions such as:

- changing AI secrets
- changing authentication/security policy
- changing billing configuration
- disabling a module
- changing platform-wide entitlements

## PLATFORM-P0-18.3 — Least Privilege

Future platform roles should be possible:

```text
SUPERADMIN
PLATFORM_ADMIN
BILLING_ADMIN
SUPPORT_ADMIN
OPERATIONS_ADMIN
SECURITY_ADMIN
```

P0 only requires SUPERADMIN, but the architecture must not hard-code a single future role.

## PLATFORM-P0-18.4 — Destructive Action Protection

Global destructive actions require:

```text
explicit confirmation
typed confirmation for critical operations
reason
audit
```

---

# 33. Platform Administration UI

## PLATFORM-P0-19.1 — Dedicated Admin Layout

Recommended:

```text
┌─────────────────────────────────────────────────────┐
│ WonderArk Platform Administration       SUPERADMIN  │
├───────────────┬─────────────────────────────────────┤
│ Dashboard     │                                     │
│ Branding      │                                     │
│ Plans         │          Main Workspace             │
│ Entitlements  │                                     │
│ Modules       │                                     │
│ AI            │                                     │
│ Countries     │                                     │
│ Integrations  │                                     │
│ Policies      │                                     │
│ Operations    │                                     │
│ Audit         │                                     │
└───────────────┴─────────────────────────────────────┘
```

## PLATFORM-P0-19.2 — Global Impact Banner

For platform-wide changes:

```text
⚠ Platform-wide change
This configuration affects all customers using this feature.
```

## PLATFORM-P0-19.3 — Desktop Tables

Use tables/proto-tables for:

- plans
- features
- entitlements
- AI providers
- integrations
- audit records
- customers
- feature flags

## PLATFORM-P0-19.4 — Responsive Mobile

Use stacked cards and progressive disclosure on smaller screens.

## PLATFORM-P0-19.5 — Professional Layout Rule

Claude Code must always:

- plan page hierarchy before implementation
- use appropriate borders/dividers
- align actions deliberately
- avoid oversized or floating buttons
- provide editable row actions where applicable
- keep related fields grouped
- prevent overflow/overlap
- test desktop/tablet/mobile
- use tables on larger screens where tabular information is clearer

This is a **generic WonderArk UI rule** and should be added to the project's permanent generic development rules.

---

# 34. Platform Dashboard Recommended Layout

```text
Platform Administration

┌──────────────────────────────────────────────────────┐
│ Platform Health                                      │
│ ✓ Operational   AI ✓   Email ✓   WhatsApp ✓         │
├──────────────────────────────────────────────────────┤
│ Customers       Active Plans       MRR               │
│ 2,840            2,516              ₹XX              │
├──────────────────────────────────────────────────────┤
│ Platform Configuration                               │
│                                                      │
│ Plans                  3 Active                      │
│ Modules                5 Enabled                     │
│ AI Providers           3 Configured                  │
│ Country Packs          6 Enabled                     │
├──────────────────────────────────────────────────────┤
│ Attention Required                                   │
│                                                      │
│ ⚠ Gemini key expires soon                            │
│ ⚠ Pro AI budget at 82%                               │
│ ⚠ WhatsApp integration degraded                     │
├──────────────────────────────────────────────────────┤
│ Recent Changes                                       │
│ Pro entitlement updated — 12 min ago                 │
│ Discovery flag enabled — 1 hr ago                    │
└──────────────────────────────────────────────────────┘
```

---

# 35. P0 Acceptance Criteria

The P0 implementation is complete only when:

- `/platform` exists.
- Unauthorized users cannot access platform pages or mutations.
- SUPERADMIN exists as a platform-level role.
- Platform configuration is separated from tenant/business configuration.
- Free/Pro/Max plans can be configured.
- Module and feature entitlements can be configured per plan.
- Quantity limits can be configured.
- Central entitlement evaluation is used by customer modules.
- Global feature flags exist.
- AI providers and keys can be securely configured.
- AI routing and budget controls exist.
- Country/compliance packs can be enabled/configured.
- Global branding can be configured and previewed.
- Platform announcements/maintenance mode exist.
- Platform-wide changes show impact before publishing.
- High-risk changes require explicit confirmation.
- Platform audit records are immutable/append-oriented.
- Configuration history exists for critical settings.
- Desktop tables and responsive layouts are implemented.
- No secrets are exposed to browser/UI/logs.
- RLS/RBAC/licensing remain enforced.
- Existing customer data and module functionality continue to work.

---

# 36. P1 Acceptance Criteria

P1 is complete when:

- Business-level temporary entitlement overrides exist.
- Support tools exist with safe impersonation.
- Billing/pricing lifecycle is configurable.
- Platform API/webhook policies are configurable.
- System health and operational dashboards exist.
- Feature rollout/staged release exists.
- Legal/policy versioning exists.
- Additional platform roles can be introduced without architectural changes.
- Configuration export/import exists without exporting secrets.

---

# 37. Recommended Implementation Sequence

## P0 Phase 1 — Control Plane Foundation

```text
PLATFORM-P0-01  SUPERADMIN
PLATFORM-P0-02  Dashboard
PLATFORM-P0-16  Audit
PLATFORM-P0-18  Security
```

## P0 Phase 2 — Commercial Configuration

```text
PLATFORM-P0-04  Plans
PLATFORM-P0-05  Entitlements
PLATFORM-P0-06  Usage/Limits
PLATFORM-P0-07  Modules
PLATFORM-P0-08  Feature Flags
```

## P0 Phase 3 — Platform Services

```text
PLATFORM-P0-09  AI
PLATFORM-P0-10  AI Cost/Safety
PLATFORM-P0-11  Email
PLATFORM-P0-12  Integrations
PLATFORM-P0-13  Country Packs
```

## P0 Phase 4 — Platform Experience

```text
PLATFORM-P0-03  Branding
PLATFORM-P0-14  Policies
PLATFORM-P0-15  Announcements
PLATFORM-P0-17  Configuration Versioning
PLATFORM-P0-19  Admin UI
```

---

# 38. P1 Sequence

```text
PLATFORM-P1-01  Config Import/Export
PLATFORM-P1-02  Business Overrides
PLATFORM-P1-03  Support Tools
PLATFORM-P1-04  Subscription Lifecycle
PLATFORM-P1-05  Platform Billing
PLATFORM-P1-06  Platform API Administration
PLATFORM-P1-07  Observability
PLATFORM-P1-08  Release Management
PLATFORM-P1-09  Legal/Policy Management
```

---

# 39. Separate Platform Branch

This work must be implemented in a dedicated Git branch:

```text
feature/platform-admin-portal
```

Do not implement these changes directly on the normal feature branch/main branch.

Recommended workflow:

```text
main
  │
  └── feature/platform-admin-portal
          │
          ├── P0 foundation
          ├── P0 plans/entitlements
          ├── P0 AI/configuration
          ├── P0 audit/security
          └── P1
```

Claude Code should:

1. Verify the current branch and clean/understand the working tree.
2. Create or switch to `feature/platform-admin-portal`.
3. Inspect the existing Core, module registry, licensing and authentication implementation.
4. Reuse existing platform capabilities rather than creating parallel mechanisms.
5. Implement one story at a time.
6. Test the story.
7. Commit the story.
8. Stop and wait for the next story.
9. Never merge into `main` unless explicitly instructed.

Suggested commit pattern:

```text
platform: add superadmin foundation
platform: add plan entitlement model
platform: add feature flag service
platform: add secure ai provider configuration
platform: add platform audit
```

---

# 40. Architectural Constraints for Claude Code

The following are mandatory:

### Do not

- put platform configuration into customer business tables
- expose SUPERADMIN through ordinary customer RBAC
- rely on frontend authorization
- duplicate the existing entitlement/licensing mechanism
- expose AI keys to the browser
- hard-code Free/Pro/Max limits in components
- hard-code country tax rules into platform UI
- silently change global configuration
- delete historical plans/configurations
- allow unaudited platform mutations
- create a second user/identity system
- create microservices merely for the admin portal

### Do

- use the existing monorepo architecture
- create platform-owned contracts
- use server-side authorization
- use RLS where applicable
- version important configuration
- audit every mutation
- reuse Core domain events where appropriate
- make configuration data-driven
- use adapter interfaces for external providers
- design rollback/recovery for high-risk settings
- preserve tenant isolation
- keep platform and customer administration visually distinct

---

# 41. Future Platform Capabilities — Not P0/P1

Potential later capabilities:

```text
Tenant health scoring
Automated abuse detection
Global usage analytics
Revenue analytics
Advanced billing engine
Marketplace/app management
Developer portal
Public API management
Partner/reseller management
White-label administration
A/B testing
AI model evaluation center
Prompt/version management
Global workflow automation
Data residency controls
Enterprise SSO configuration
SCIM provisioning
Advanced security center
```

These should not block P0/P1.

---

# 42. Final Product Definition

The Platform Administration Portal should become WonderArk's **central control plane**:

```text
                    WONDERARK PLATFORM
                           │
        ┌──────────────────┼──────────────────┐
        ↓                  ↓                  ↓
     COMMERCE           PRODUCT            OPERATIONS
        │                  │                  │
     Plans             Modules             Health
     Billing           Features            Integrations
     Entitlements      Limits              Maintenance
        │                  │                  │
        └──────────────────┼──────────────────┘
                           ↓
                    PLATFORM SERVICES
                           │
             ┌─────────────┼─────────────┐
             ↓             ↓             ↓
            AI          Compliance      Security
          Providers       Packs          Policies
             │             │             │
             └─────────────┼─────────────┘
                           ↓
                      ALL CUSTOMERS
```

The central principle is:

> **One platform control plane, one source of truth for global configuration, strict SUPERADMIN governance, versioned changes, and zero leakage between platform administration and customer administration.**

---

# 40. Organization Addresses and Environments (added 2026-10-13)

Brought over from WonderID (`luvchakra/wonder-id`, then named `wonder-agent`, 2026-10-13). Mapping and the owner's
decisions: `docs/design/organization-addresses-environments.md`. In WonderArk the organization
is the **business**; each environment is a sibling business with its own data.

## PLATFORM-P1-10.1 — Organization Address

Every business has a validated address prefix (its slug: 3–32 lowercase letters, digits and
hyphens, reserved words refused) and is served at `<slug>.<BASE_APP_HOST>`. The host resolves
to a business (cached briefly, existence only); unknown → 404, lookup failure → 503, never a
fallback to another business. The host never authorizes: membership does.

## PLATFORM-P1-10.2 — Address Sign-in

On an organization's address only its active members sign in; a suspended or disabled
organization refuses sign-in. Social sign-in returns to the same address.

## PLATFORM-P1-10.3 — Main Address Landing

With `ORG_ADDRESS_REQUIRED`, the main domain is the landing page only: a signed-in person goes to
their last-used organization's address (else their first; none → create one; a vendor admin with
none → the console). API, webhooks and cron stay on the main domain.

## PLATFORM-P1-10.4 — Environments

Production, development, test and staging, each its own business linked by a vendor-side
`parent_business_id` (no FK). Addresses `<prefix>`, `-dev`, `-test`, `-staging`, never stacked;
production can be added to an organization set up as another environment; one of each kind.

## PLATFORM-P1-10.5 — Environment Colours and Switching

Production green, Development blue, Test amber, Staging violet, Sandbox grey. The switcher shows
the organization with a coloured dot and one-click chips for its other environments.

## PLATFORM-P1-10.6 — One Plan per Organization

Every environment shares its organization's plan; new environments inherit it; a provider-billed
plan is never overwritten silently.

## PLATFORM-P1-10.7 — Remove Environment

Removing an environment decommissions it (data kept, nobody signs in) and frees its address and
slot. Removing the organization's own environment removes the whole organization.

## PLATFORM-P1-10.8 — Manage Organizations (Owner)

Owners rename the organization (environments follow), disable or enable it or one environment,
and add environments. Every check runs in the database as the caller; an owner lifts only their
own disable, never a vendor suspension.

## PLATFORM-P1-10.9 — Paid Environments

An order row is written first (one open order per organization and environment), then the
environment is set up; a failure marks the order failed and says so. Test payments
(`payment_mode = 'test'`) until a payment provider is wired (owner decision 2026-10-13).

## PLATFORM-P1-10.10 — Organizations Console

Vendor-only list of organizations (name, owner, plan, status, Manage; test organizations apart;
decommissioned hidden unless asked) and an organization page (environments, add/remove, owners,
plan).

## PLATFORM-P1-10.11 — Environment Console

Environment page: badge and status, per-business counts and recent load ("Unavailable", never 0,
when unreadable), address rename, environment type, plan (read-only), private notes, suspend /
activate / remove.

## PLATFORM-P1-10.12 — Organization Details

Vendor-only details: description, contact (name, email, phone), company (name, email, phone),
industry, user base size, country, website; validated in a tested pure function and by database
checks.

## PLATFORM-P1-10.13 — Organization Announcements

Announcements for everyone or for one organization, with an optional end, and End now (record
kept).

## PLATFORM-P1-10.14 — Organization Onboarding

Creating an organization asks for its name, an address prefix (follows the name until edited,
with a live address preview) and its environment, with Back and Cancel.

## PLATFORM-P1-10.15 — New Business Lands On Its Own Address

Creating a business sends its founder to the new address's sign-in and back to `/business`
(a session belongs to one address), instead of a path that 404s there.

## PLATFORM-P1-10.16 — Platform Admin Signs In On The Main Address (owner, 2026-11-21)

The main address is the landing page and WonderArk's own console. A platform admin who signs
in there lands on `/platform` (the sign-in itself sends them, `mainAddressLanding()`, and so
does `/go` in landing-only mode; the proxy then asks for the second factor).
The console's header has **Your business** (`/go?to=business`) and **Sign out**. From any
organization's address, the avatar menu shows **Platform admin** to an email in
`PLATFORM_ADMIN_EMAILS`; it leads to the console on the main address, where the person signs
in and is returned to `/platform`. The link is not a gate: the proxy and every console read
check the caller.

## PLATFORM-P1-10.17 — Separate Variables For Business Admin And Platform Admin (owner, 2026-11-21)

`PLATFORM_ADMIN_EMAILS` is WonderArk's own console (`/platform`). `BUSINESS_ADMIN_EMAILS` is
the account tools at `/dashboard/admin` (demo data), which act on any business account; it
opens nothing in the console and no business's own data. A platform admin may use the account
tools too, so the owner needs only the first.

---

# 41. MCP Server (added 2026-10-14)

## PLATFORM-P1-11.1 — Read-only MCP Server

An MCP endpoint (`/api/mcp`, Streamable HTTP, stateless, JSON responses) so an agent can read a
business's records. Authenticated with that business's API key as the bearer token; every tool
reads through the public API v1, so the key's business, module licences, permissions and rate
limit apply unchanged. Tools: `list_records`, `get_record`; resource: the API's OpenAPI document.
Nothing it exposes writes or acts.

## PLATFORM-P1-11.2 — AI Agent over MCP

WonderArk's AI assistant as the MCP tool `ask_assistant` (owner's choice 2026-10-14, "Ask the
assistant"). The tool reads the latest records of the kinds asked for (all when omitted) through
the public API v1 with the connecting key, skips and reports what the key can't read, and has the
assistant answer only from those records, quoted as data. The answer is labelled AI-generated and
names the records it drew on; a refused, unconfigured or failed answer is a tool error, never an
answer. It changes nothing. Runs on the platform's AI credential (no signed-in session to read the
business's own key with), records every call in `core.ai_runs`, and honours the AI feature kill
switch (`answer_business_question`).

---

# 42. AI Replies on WhatsApp (added 2026-10-14)

Design and owner decisions: `docs/design/crm-whatsapp-ai-replies.md`. Phase 1 (12.1–12.4)
drafts only; phase 2 (12.5–12.6) sends on its own -- built 2026-10-17 after the owner approved
it.

## PLATFORM-P1-12.1 — AI-drafted WhatsApp replies

For a WhatsApp account in "draft and approve" mode, a new conversation's draft is a real
answer written from the business's facts (falling back to today's acknowledgement when the
model can't answer, the topic is sensitive, the output is invalid or the provider is down).
A person edits or sends it.

## PLATFORM-P1-12.2 — Business facts for replies

The facts a reply may use, gathered by plain code with an id each: business profile (hours,
address, contact, website), recorded products and prices, product knowledge.

## PLATFORM-P1-12.3 — Order and job status facts

The sender's own open orders and jobs, found by the phone number the message came from.

## PLATFORM-P1-12.4 — Reply provenance

Every AI draft records the facts it used and its AI run; the ticket thread labels it as AI.

## PLATFORM-P1-12.5 — Auto-send mode

Per WhatsApp account, opt-in: a confident answer on an allowed topic is sent without a person,
after a saved, policy-checked, idempotent, audited proposal.

Status: built 2026-10-17 (`crm.channel_connection.ai_reply_mode`, `crm.ai_auto_replies`,
`processWhatsAppAutoReply()`). Auto mode answers from the business profile and products only;
order/job status stays with a person.

## PLATFORM-P1-12.6 — Auto-reply limits

100 auto-replies per business per day, 3 per conversation, the 24-hour window, opt-outs, and
the AI kill switch.

Status: built 2026-10-17, enforced in `crm.claim_ai_auto_reply()` (limits, one per message,
licence) and `preClaimSkipReason()` (window, opt-out, kill switches). Over the limit nothing is
sent automatically; the "someone will reply" acknowledgement from the design's decision 4 is
not sent either.

## PLATFORM-P1-12.7 — WhatsApp reply drafts over MCP

The MCP server's `draft_whatsapp_reply` tool: the same draft for an agent connected with a
business API key, pinned to the key's business, its CRM licence and its `crm.view` permission.
Draft only; it is saved for the team and nothing is sent.

## PLATFORM-P1-11.3 — MCP entity types

Each MCP tool declares what it is in its `_meta` (`wonderapps.biz/entity`: `ai_agent` or
`tool`); AI agents also declare how far they go (`wonderapps.biz/ai`: answer-only or
draft-only, AI-generated output, never acts), so a client lists them as agents without guessing.

---

# 43. Careers via WonderWorks (added 2026-10-21)

WonderWorks (https://works.wonderapps.biz) owns the jobs, the applications, every email to the
applicant and the hiring team, reminders, decisions and data deletion. This app shows its data
and forwards what an applicant submits; it stores no applicant data. Reference implementation:
WonderID (`modules/careers/wonderworks.ts`, `app/careers/*`).

## PLATFORM-P1-13.1 — Public Careers pages

`/careers` (open jobs, or "No open positions right now"), `/careers/{id}` (description as plain
text, Share, Apply form with a honeypot and a consent line using WonderWorks' `retentionMonths`,
schema.org JobPosting) and `/careers/status?t=` (status and Withdraw; noindex, no referrer).
Applications and withdrawals go through this app's server actions, validated and rate-limited
per address (about 10 applications an hour), then to WonderWorks through a server-only client
(`packages/core/src/careers/wonderworks.ts`: fixed https host, Bearer key, 8 s timeout, one GET
retry, no POST retry, 429 respected, job list cached 60 s). "Sent" only after a 200. A Careers
link sits in the site footer.

## PLATFORM-P1-13.2 — Career-site key

`/platform/careers`: a superadmin saves, replaces or clears the WonderWorks career-site key
(`wjcs_…`) without a redeploy and tests the connection (Connected with the job count, Wrong
key, Unavailable). Stored encrypted in `platform.careers_connection` (service role only), shown
only as a mask, and each save or clear recorded in `platform.audit_log` with the last four
characters. `WONDERWORKS_CAREERS_KEY` is the fallback when no key is saved.

## PLATFORM-P1-14.1 — Platform Keys

`/platform/keys`: a superadmin sets, replaces or removes the platform's own keys and settings
(the Resend key and From address, the email webhook secrets, the WorksLake gateway address and
key, the WhatsApp and Meta webhook secrets) without a redeploy. Each is stored encrypted in
`platform.platform_keys` (service role only; no grant to `authenticated`, not even a
superadmin), shown only as a hint, and every change is recorded in `platform.audit_log` with a
reason and a fingerprint. The application reads a key with `platformKey(NAME)`
(`packages/core/src/admin/platform-key-store.ts`): the saved value, else the deployment's
variable of the same name; saved values are read at most once a minute per server instance.
The names are a registry in code (`platform-key-registry.ts`), which also lists the variables
that must stay in the deployment and why. The AI key keeps its own home on AI Providers.

## PLATFORM-P1-14.2 — Import from deployment

One button on the Keys page copies every value the deployment sets, and the platform does not
have yet, into the encrypted store, on the server: no value is shown, returned or logged. The
deployment's `PLATFORM_AI_API_KEY` goes to the AI Providers store through the same tested,
audited path as a key typed there, and Anthropic is switched on. Pressing it twice copies
nothing the second time. The page then names the deployment variables that hold the same
value as the platform, which can be deleted from the hosting dashboard.

## PLATFORM-P1-14.3 — Minimum Deployment Variables (owner, 2026-11-21)

AI-credit purchases read Razorpay's keys from Billing → Providers (the store subscriptions
already use) before the deployment's `RAZORPAY_*` variables, so no payment key needs setting
in the deployment. What must stay there, and why, is listed in
`docs/ops/deployment-setup.md` and on the Keys page.

## PLATFORM-P1-14.4 — Send Test Email (owner, 2026-12-25)

"Send test email" beside the Keys page's Email heading: a superadmin types an address and one
fixed message goes through the saved SMTP mailbox. The page reports accepted, failed (with the
reason) or outcome unknown, and never retries. It does not cover sign-up and password-reset
emails, which Supabase Auth sends with its own SMTP settings (`docs/ops/deployment-setup.md`).

## PLATFORM-P1-15.1 — Live Database Matches the Code (owner, 2026-12-24)

Migrations are applied to the hosted database by hand, and nothing noticed when one was
missed. `platform.schema_snapshot()` (service role only) returns a fingerprint of every
table, view, constraint, index, policy, grant, trigger and function in the platform's own
schemas. `packages/core/src/admin/schema-manifest.json` holds the same fingerprints, built
from the migrations by `npm run build:schema-manifest`. System Health compares the two:
anything missing, different or extra is a critical alert that names the objects, and the
daily alert email carries it. If the function itself is missing, that counts as a mismatch;
if the comparison can't run, the page says so and never reports a match.
Comments inside functions are ignored, and so are read-only policies for the owner's
`wonderapps_dashboard` usage login, which is set up outside this repository.

CI fails when a migration is added without rebuilding the manifest
(`scripts/test-platform-schema-manifest.mjs`), and the nightly run checks the manifest
against a full Supabase stack (`e2e/multi-user/background-work.spec.ts`).

## PLATFORM-P1-16.1 — Launch Lean (owner, 2026-12-24)

A new business sees the features it needs to find customers, talk to them, do the work, hold
stock, invoice and keep its books. Everything else that is built stays hidden until a
superadmin switches it on, for named businesses or for everyone, in **Launch features** on
`/platform/feature-flags`.

The list is `packages/core/src/lib/launch-features.ts`; on or off is a `platform.feature_flags`
row with the same key, and **no row means hidden**, so nothing has to be run on the database.
Hidden removes menu items, tabs, tiles, alerts and links, and the page's address answers
"isn't available yet" (`packages/core/src/db/middleware.ts`). It is presentation, not a
security boundary: data is kept, background work already set up keeps running, and licences,
roles and RLS are unchanged. If the flags can't be read, the features stay hidden.

| Module | Feature | Key | Why it waits |
|---|---|---|---|
| Discovery | Marketing | `discovery_marketing` | Overlaps with Acquisition, and it plans posts but can't publish them to any channel. |
| Discovery | Funding | `discovery_funding` | Only for founders raising money, not for running a business day to day. |
| Discovery | Automatic discovery and run history | `discovery_automation` | Its repeat schedules are saved but don't run yet. |
| Discovery | Opportunities and watchlist | `discovery_opportunities` | A second way to rank prospects. Useful once there are many of them. |
| CRM | Google reviews | `crm_reviews` | Each business must connect a Google Business Profile. |
| CRM | Lost business and reactivation | `crm_recovery` | Needs months of conversations and customers. Unanswered messages already show in Conversations. |
| CRM | CRM analytics | `crm_analytics` | Needs at least a month of replies to say anything. |
| CRM | CRM exceptions | `crm_exceptions` | Only for businesses using CRM and Service together, with parts and assessments. |
| CRM | Routing rules | `crm_routing_rules` | For teams sharing out incoming messages. Rules already saved keep working while hidden. |
| Inventory | Stock transfers | `inventory_transfers` | Only for businesses with two or more warehouses. |
| Account | Audit log pages | `module_audit_logs` | For larger teams and auditors. Changes are still recorded while hidden. |
| Finance | e-Invoicing and e-way bills | `finance_einvoicing` | Each business needs its own GSP account, and it hasn't been tried with a live one. |
| Finance | Advanced GST tools | `finance_gst_tools` | Filing readiness, GST ledger and GSTR-2B matching are accountant's tools. GST Filing stays on. |
| Finance | Budget, recurring entries and dimensions | `finance_planning` | Needs settled books first. Recurring entries already set up keep posting while hidden. |
| Finance | Tax evidence | `finance_evidence` | A file store for notices and challans, used after the first few returns. |
| Finance | Operational reports | `finance_operational_reports` | Needs a few months of sales and purchases. Financial Reports stays on. |
| Account | API keys | `business_api_keys` | For developers connecting other software. Keys already issued keep working while hidden. |
| Account | Extra environments | `business_environments` | Development, test and staging copies. Payment for them is still in test mode. |

Two exceptions on purpose: a post opened from Acquisition is still editable although Marketing
is hidden, and Finance's Backfill and Exceptions stay because they repair missing entries.
To add a feature to the list, add an entry there; to retire one for good, remove the entry.

## PLATFORM-P1-17.1 — Website claims match the app (owner, 2026-12-24)

No payment provider is enabled and no plan has a price, so the website and help say online
payment isn't open yet and every module is free to turn on for now. AI-written messages wait
for a person unless a business turns on "Send automatically", and the website says so. The AI
credits section shows a sentence instead of Buy buttons while Razorpay has no keys.

**When online payment is switched on,** update this wording in the same change: `faq.tsx`
in `apps/web/components/marketing/`, `/pricing`, the Billing & AI
answers in `packages/core/src/help/faq.ts`, and §7 of the Getting started guide.

## PLATFORM-P1-18.1 — The portal is tested as its admin uses it (ARK-06, 2026-12-24)

The nightly suite checked only that other people are turned away. It now has a platform admin
of its own, in the throwaway test database only, who sets up two-factor sign-in and uses the
portal: every page in the menu (desktop and phone), plans, billing, module switches and AI
routing (`apps/web/e2e/platform/`, scenarios ADM-* in `docs/testing/E2E_TEST_PLAN.md`).

Found and fixed: changes to billing providers, billing settings and plan prices were recorded
but never listed in Audit Search.

Still open: a paid checkout, refund and provider sync need the provider's test keys. A module's
platform-wide switch is enforced by the app, not by the database's own policies.

## PLATFORM-P1-19.1 — Feedback from users (owner, 2026-12-25)

"Make the feedback option prominent so users can give their feedback. Make disable possible in
platform admin." There was none, so this adds one: a **Feedback** button in the top bar of every
signed-in app page, with one message box. On a phone the bar shows its icon, so the whole
business name still fits (PLATFORM-NAV-P0-03.5), and the menu has the labelled button. Messages go to
`platform.user_feedback` and are read at `/platform/feedback`, which also holds the one switch
that turns it off for everyone (`platform.feedback_settings`, audited). On by default.

A message carries the sender, the business and the page's path, never a query string. Ten an hour
per person. It is part of the sender's own data download. Nothing is emailed to admins.

## PLATFORM-P1-19.2 — Complaints as well as feedback (owner, 2026-12-29)

"Make it feedback/complaints." The button, its box and the portal page are now **Feedback /
complaints**. The sender chooses Feedback or Complaint, and `platform.user_feedback.kind` keeps the
choice. The switch, the hourly limit and the data download cover both.

## PLATFORM-P1-19.3 — Messages become customer tickets (owner, 2026-12-29)

"Once that is submitted, create a ticket in the system." After saving a message and thanking its
sender, the live server hands it to the WonderApps ticket system
(`packages/core/src/feedback/tickets.ts`), with no name, email or business. The daily health job
retries for a week, then alerts. Deleting an account has the ticket system drop the text; WonderArk
itself never deletes a message. `/platform/feedback/<id>` is where a ticket links back to. Built
switched off: `platform.feedback_settings.tickets_enabled`. Operations: `docs/ops/deployment-setup.md`.

## PLATFORM-P1-20.1 — Free to use until 31 March 2027 (owner, 2026-12-25)

"Mention clearly that the application is free for use till 31st March 2027, and after that any
payment details will be published." The public pages, sign-up, the Executive Dashboard and the
billing pages say so. No plan, plan price or credit-pack price is shown. Paid checkout, plan
changes and credit purchases are refused on the server, and every module can be turned on whatever
the plan, even if payment keys and prices are saved in the portal.

"Keep this free message subtle not in middle of pages" (owner, 2026-12-26): it is now one line of
small print, `FREE_USE_LINE`, in the public footer and at the bottom of sign-up, the Executive
Dashboard and the billing pages. No banner, no card, no home page section. The Pricing page has it
as its own text, and the FAQ, help and Terms still answer what it costs.

The switch is `PLANS_PUBLISHED` in `packages/core/src/billing/free-period.ts`. It doesn't follow
the calendar: no price appears and no charge becomes possible by itself on 1 April 2027.

**When the plans are published,** set it to true and, in the same change, update the cost answer in
`apps/web/components/marketing/faq.tsx`, "Plans, fees and payment" in
`apps/web/lib/legal-content.ts`, the Billing & AI answers in `packages/core/src/help/faq.ts`, §6 and
§7 of the Getting started guide, and the tests naming this story. If the date passes before the plans
are ready, change `FREE_UNTIL` and the same wording.

## PLATFORM-P1-21.1 — "Coming soon" at sign-in (owner, 2026-12-28)

"Show coming soon for signup and sign in for users, grey out the buttons, give option in platform
admin to enable them back. Only for platform admin keep option open to login and use it as user or
admin." The switch is on `/platform/sign-in` and is the `public_sign_in` row of
`platform.feature_flags`. No row means "Coming soon".

- **Who gets in while it is closed:** platform admins and pilot users (21.3) only, through "Already
  have access?" in the public footer and on the sign-in page. Admins can also open `/platform`.
- **The server decides,** not the page: `apps/web/lib/public-sign-in-gate.ts` for passwords,
  Google and emailed links, and two triggers on `auth.users` and `auth.sessions` for anyone who
  calls the sign-in service directly. The triggers act only once the row exists and is off, so
  after the first release someone saves it: `insert into platform.feature_flags (feature_key,
  enabled) values ('public_sign_in', false) on conflict (feature_key) do nothing;`
- **Already signed in** people stay signed in and can still change their password or delete their
  account. Once signed out they wait like everyone else, including on another business's address.
- **Business invitations** can't be accepted while it is closed. They still expire after 7 days.
- **Booking pages, estimates, customer portals and business sign-up pages** aren't sign-in and
  keep working.

## PLATFORM-P1-21.2 — Waitlist (owner, 2026-12-28)

"Also add an easy option to join the waitlist." One email field beside "Coming soon" on the home,
sign-in and sign-up pages. Addresses go to `platform.waitlist` and are listed on
`/platform/sign-in`, where one can be removed. The form gives the same answer whether or not the
address was already there, takes ten tries an hour from one visitor and 500 new addresses an hour
in all. Nothing is emailed to the list.

## PLATFORM-P1-21.3 — Invite links for pilot users (owner, 2026-12-28)

"Give admin option to create invite links for pilot users, which should allow them to sign-up
normally as pilot users." Links are made on `/platform/pilot-users`, each with a name and, if
wanted, a last day and a limit on people. The page lists the links and who joined with each.

- The link opens `/invite/pilot/<token>`: the usual sign-up, by password or Google. The address is
  asked for either way, because Supabase makes a Google account before the person is back with us.
  The server holds a place for that address for an hour (`platform.pilot_admissions`), and the
  database triggers from 21.1 turn it into a pilot user or refuse the account.
- Someone who already has an account becomes a pilot user by signing in after using a link.
- Pilot users sign in and out as they like while "Coming soon" is on. Switching a link off, its
  last day and its limit stop new people only.
- Only a hash of a link is kept, so it is shown once.
- A pilot user's invited colleagues need a pilot link too, until sign-in opens.
