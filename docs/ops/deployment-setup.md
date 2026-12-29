# Deploying WonderArk (operator notes)

Internal: for whoever operates a WonderArk deployment. Moved out of the in-app Getting
Started guide on 2026-10-21, because every signed-in customer could read it there and it
described how the platform is configured (environment variables, secret handling,
provider setup) rather than anything a business user does. Keep operator detail here, not
in `docs/user-guides/`.

## 1. Environment variables

If you're standing up your own instance, `apps/web/.env.example` documents
every variable. Grouped by purpose:

| Purpose | Variables |
|---|---|
| Supabase connection | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server-only, never expose to the browser) |
| Branding | `NEXT_PUBLIC_BRAND_NAME` (defaults to "WonderArk") |
| Outbound email | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`, `SMTP_FROM_NAME` (optional) |
| Inbound email | `EMAIL_INBOUND_WEBHOOK_SECRET` |
| AI credit purchases | Not needed: buying credits uses Razorpay's keys saved on **Platform Admin → Billing → Providers**. `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` are only a fallback |
| BYOK key encryption | `API_KEY_ENCRYPTION_SECRET` — a 32-byte base64 secret; **never rotate this once customers have connected keys**, it makes every stored key permanently undecryptable. It also signs the unsubscribe links in outreach email (outreach won't send without it, and rotating it invalidates links already sent) |
| Platform-wide AI fallback | `PLATFORM_AI_API_KEY` — optional; lets accounts without their own key still use AI features, against their normal usage caps. A key set on the superadmin portal's **AI Providers** page takes precedence over this variable, and needs no redeploy |
| Scheduled jobs | `CRON_SECRET` — checked on the background event-drain endpoint |
| Platform admins | `PLATFORM_ADMIN_EMAILS` — comma-separated emails that may open the `/platform` portal (WonderArk's own console) and see **Platform admin** in the avatar menu. Signing in on the main address lands them on the portal. They may also use the demo-data tool |
| Business admins | `BUSINESS_ADMIN_EMAILS` — optional; comma-separated emails that may use only the demo-data tool at `/dashboard/admin`, which acts on any business account. No portal access |
| CRM channel webhooks | `CRM_META_APP_SECRET`, `CRM_META_WEBHOOK_VERIFY_TOKEN`, `CRM_WHATSAPP_APP_SECRET`, `CRM_WHATSAPP_WEBHOOK_VERIFY_TOKEN` — optional; each business enters its own Meta app's secret when it connects, and these are used only for an account without one. See the [CRM guide](/help/crm#connecting-a-channel-whatsapp-instagram-facebook) |
| Organization addresses | `BASE_APP_HOST` — turns on `<prefix>.<host>` addresses (for example `ark.wonderapps.biz`); `ORG_ADDRESS_REQUIRED` — makes the main address the landing page only |
| Environment payments | `BILLING_TEST_PAYMENTS` — test-mode payments for **Add an environment** |
| SEO | `NEXT_PUBLIC_SITE_URL` — optional, falls back to the current deployment URL |
| Careers (WonderWorks) | `WONDERWORKS_CAREERS_KEY` — optional fallback for the career-site key (`wjcs_…`); a key saved on **Platform → Careers** takes precedence and needs no redeploy. `WONDERWORKS_BASE_URL` — tests/staging only; must be an https `*.wonderapps.biz` address, anything else is refused |

### Platform Admin → Keys (PLATFORM-P1-14.1)

Most of these no longer need to be deployment variables. A superadmin sets them on
**Platform Admin → Keys** (`/platform/keys`): the value is stored encrypted in
`platform.platform_keys`, is in use within a minute with no redeploy, and each change is
recorded in the audit log with a reason. A value saved there is used instead of the
deployment's variable of the same name; the variable stays the fallback until you remove it.

| Set on the Keys page | Stays in the deployment, and why |
|---|---|
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`, `SMTP_FROM_NAME`, `EMAIL_INBOUND_WEBHOOK_SECRET` | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`: needed to reach the database the keys are stored in |
| `WORKSLAKE_GATEWAY_URL`, `WORKSLAKE_GATEWAY_API_KEY` | `API_KEY_ENCRYPTION_SECRET`: encrypts every stored key, so it is kept apart from them |
| `CRM_WHATSAPP_APP_SECRET`, `CRM_WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `CRM_META_APP_SECRET`, `CRM_META_WEBHOOK_VERIFY_TOKEN` | `CRON_SECRET`: the hosting provider's scheduler sends it itself and reads it only from the deployment |
| `PLATFORM_AI_API_KEY` → the **AI Providers** page (its own encrypted store, tested against the provider) | `BASE_APP_HOST`, `ORG_ADDRESS_REQUIRED`: read on every request before the database |
| | `PLATFORM_ADMIN_EMAILS`: who may open the portal, kept outside it |

**Moving an existing deployment over:** open the Keys page and press **Import from
deployment**. The server copies each value the deployment sets, and the platform does not
have yet, into the encrypted store (the AI key is tested and its provider switched on). No
value is shown or leaves the server. The page then lists which deployment variables hold
the same value as the platform and can be deleted from the hosting dashboard.

**Checking the mailbox:** press **Send test email** beside the Email heading and enter your
own address (PLATFORM-P1-14.4).

**Sign-up, password-reset and other account emails (ARK-83)** are written and sent by the app from
this same mailbox, with the published branding. Supabase Auth still makes the links and counts the
emails. Its **Send Email Hook** (Supabase dashboard → **Authentication → Hooks**, type **Postgres**,
schema `platform`, function `queue_auth_email`) puts each one in `platform.auth_emails`, and the
database posts it to `<main address>/api/webhooks/auth-email`, so nobody signing up waits for a
server or a mailbox. Before switching the hook on, say where the app is:
`insert into platform.auth_email_settings (app_url) values ('https://<main address>');`
Each row there says how that email ended, with the mail server's Message-ID, and is kept for 30
days. One that surely didn't go is tried twice more; if it still fails it is on Platform Admin's System Health page and emailed to platform admins; one
that never reached the app is found by the daily check.

**If these emails stop arriving, switch the hook off.** Supabase then sends its own versions again,
through its own SMTP settings (**Authentication → Emails → SMTP Settings**), which must stay filled
in with the same mailbox. Leave the hook off on the test site: it sends nothing.

**Supabase's own versions (EMAIL-BRAND-01)**, the fallback, are set on the Supabase project from the files in
`supabase/templates/`, which `packages/core/src/email/auth-templates.ts` generates (edit that
file, then run its test with `-u`). A deployment does not apply them: after a change, send each
file and its subject with `PATCH /v1/projects/<ref>/config/auth` on the Supabase Management API
(`mailer_subjects_<name>`, `mailer_templates_<name>_content`), or paste them under
**Authentication → Emails → Templates**. The links use a token hash, so they work on a
different device from the one that asked for them. That needs every address people sign up from
in **Redirect URLs**, as in §2. Because of it, the dashboard's own "Send password recovery"
button sends a link that doesn't open; use **Forgot password?** on the sign-in page.

**After renaming the product on Platform admin → Branding (BRAND-14)**, update these three
fallback emails too: the app can't. Call `setBrand()` with the published branding,
send what `authEmailTemplate()` returns as above, and set `smtp_sender_name`.

None of this is needed by an ordinary business user signing up on an
existing WonderArk deployment — it's only relevant to whoever operates the
deployment itself.

### Database changes

Migrations in `supabase/migrations/` are not applied by a deployment. After merging one,
run its SQL in the Supabase project's SQL editor, in filename order. Then open **Platform
Admin → System Health**: it compares the live database with the code and names anything
missing or different (PLATFORM-P1-15.1). The daily alert check raises the same mismatch.

When you add a migration, run `npm run build:schema-manifest` and commit the result.

## 2. Enabling Google sign-in

The application code for Google sign-in is already in place — the
"Continue with Google" button, the OAuth redirect, and the
`/auth/callback` handler that turns Google's response into a session. What
it needs is credentials, and those are configured outside the codebase, in
two places. Until they exist the button is hidden rather than shown and
broken, so enabling Google is a configuration change only: nothing to
deploy, nothing to rebuild.

### Step 1 — Create OAuth credentials in Google Cloud

1. Open the [Google Cloud Console](https://console.cloud.google.com/) and
   select (or create) a project for this deployment.
2. **APIs & Services → OAuth consent screen.** Choose **External** unless
   every user will have an account in your own Google Workspace, then fill
   in the app name, a support email, and your logo. Add the scopes
   `.../auth/userinfo.email`, `.../auth/userinfo.profile` and `openid` —
   these are the defaults and are all WonderArk asks for.
   While the consent screen is in **Testing**, only the accounts you list
   as test users can sign in; **Publish** it before go-live.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID.**
   Application type: **Web application**.
4. Under **Authorised JavaScript origins**, add the origins people will
   actually load the app from — e.g. `https://your-domain.com` and, for
   local work, `http://localhost:3000`.
5. Under **Authorised redirect URIs**, add **one** URI, and it is Supabase's,
   not your app's:

   ```
   https://<your-project-ref>.supabase.co/auth/v1/callback
   ```

   This is the single most common thing to get wrong. Google redirects to
   Supabase, and Supabase then redirects to WonderArk's own
   `/auth/callback` — so your own domain does not belong in this field. A
   mismatch here shows up as `redirect_uri_mismatch` at sign-in time.
6. Copy the **Client ID** and **Client secret**.

### Step 2 — Turn the provider on in Supabase

1. Open the Supabase dashboard for this deployment's project →
   **Authentication → Providers → Google**.
2. Toggle it **Enabled**, paste the Client ID and Client secret, and save.
3. Still in Authentication, check **URL Configuration**:
   - **Site URL** — your production origin (e.g. `https://your-domain.com`).
   - **Redirect URLs** — add `https://your-domain.com/auth/callback`, plus
     `http://localhost:3000/auth/callback` for local development and a
     wildcard for preview deployments if you use them
     (e.g. `https://*-your-team.vercel.app/auth/callback`).

   WonderArk always asks Supabase to send people back to
   `{origin}/auth/callback`, taking the origin from the request itself, so
   the same build works in local dev, previews and production — but every
   origin you want that to work from has to be on this allowlist.

That is the whole of it. Within an hour (the button's cached view of
the project's settings), or at once after a new release, the
Google button appears on both the login and signup pages.

### Checking it worked

```
curl -s -H "apikey: <your-publishable-key>" \
  https://<your-project-ref>.supabase.co/auth/v1/settings | grep google
```

`"google": true` means the provider is live. This is the same endpoint the
login page itself asks, so if it says `true`, the button is showing.

### What happens to someone who signs in with Google

They land on the same dashboard an email signup does, with their
Google display name and profile picture already filled in, and no password
on the account. If they later want to sign in with a password instead, they
can set one through **Forgot password?** on the login page — the reset email
goes to the same address Google verified.

## 3. Enabling Microsoft and LinkedIn sign-in

**Continue with Microsoft** and **Continue with LinkedIn** work exactly like
the Google button (§2): the code is already in place, each button is hidden
until its provider is switched on for the deployment, and turning one on is a
configuration change only — nothing to redeploy. Within about an hour of
enabling a provider its button appears on both the login and the signup page.

For each provider you do the same two things as for Google:

1. **Register an app with the provider** (Microsoft's or LinkedIn's developer
   console) and copy its client ID and client secret. As with Google, the
   redirect URI you register is the *authentication service's* callback
   address for your project (the one described in §2), not your own domain.
2. **Turn the provider on** in the authentication service's Providers
   settings and paste in the ID and secret. Microsoft is listed there as
   **Azure (Microsoft)**; LinkedIn as **LinkedIn (OIDC)** — use the OIDC
   one. Check that your site's address and `/auth/callback` are on the
   service's redirect allowlist, exactly as in §2.

If someone clicks a button for a provider that isn't switched on (for example
while the setting is still propagating), they get a plain message saying that
sign-in isn't switched on for this deployment yet and to use email and
password or ask an administrator, rather than a technical error.

People who sign in with Microsoft or LinkedIn are treated like those who use
Google: a first sign-in creates the account and lands on the dashboard
(an invitee goes back to their invitation), and there is no password
on the account until they set one through **Forgot password?**.

## What must stay in Vercel (2026-11-21)

Everything else is set on the Platform Admin portal (Keys, AI Providers, Billing → Providers, Careers). Nine variables stay, each because the portal cannot hold it:

| Variable | Why it stays |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Where the database is; built into the browser's pages |
| `SUPABASE_SERVICE_ROLE_KEY` | The key the server reads the portal's saved keys with |
| `API_KEY_ENCRYPTION_SECRET` | Decrypts every saved key; kept apart from the database it protects |
| `CRON_SECRET` | Vercel's scheduler sends it with each scheduled job and reads it only from here |
| `BASE_APP_HOST`, `ORG_ADDRESS_REQUIRED` | Read on every request before the database, to tell an organization's address from the main one |
| `PLATFORM_ADMIN_EMAILS` | Who may open the portal; kept outside it so a mistake there cannot lock everyone out |
| `PORTAL_EMAIL_KEY` | Proves to the WonderApps portal that WonderArk is asking; see below |

`BUSINESS_ADMIN_EMAILS` is optional. Vercel sets `VERCEL_URL` and `VERCEL_PROJECT_PRODUCTION_URL` itself.


## Where new members come from (ARK-84)

Each new account's source is saved once in `platform.member_sources`. The WonderApps portal reads
the totals from `wonderapps_dashboard.new_members_by_source`, with its own read-only login. Keep
the `wonderapps_dashboard` schema out of Supabase's exposed API schemas.

To leave one of our own test accounts out of the totals, add its id, never its email address:
`insert into wonderapps_dashboard.excluded_accounts (account_id, note) values ('<user id>', 'our own test account');`

The portal's other WonderArk numbers follow the same rule. `wonderapps_dashboard.left_out` lists the
people and businesses that never count: admins, test addresses, listed ids, and the owner's own
addresses in `wonderapps_dashboard.own_addresses` (typed into the live database only, never here). A
business counts while one real person is in it. WonderApps' script `leave-out-own-accounts.sql` hides
those rows from the portal's login in every table it reads. Run it again when that login can read a new
table. Done when `wonderapps_dashboard.left_out_check` is empty.

**The Users page.** `wonderapps_dashboard.users_list` gives the portal one row per real account: name,
email, dates, plan, status, and facts and counts under `details`. It follows the same list, so our own
and test accounts never appear. Unlike the totals, it holds personal data: only the portal's login may
read it. Never add secrets, IP addresses, or anything people write or keep in the app.

One table is marked by hand, once, after the first run. It holds an account's AI keys, which are only
counted for real businesses:
`insert into wonderapps_dashboard.left_out_marks values ('discovery.ai_provider_credentials', 'no accounts');`

## Where crash and health alerts go (PLATFORM-P1-07.4)

The owner sets the addresses on the WonderApps portal's Email page. Just before sending an alert,
the live site asks the portal where it goes (`packages/core/src/email/portal-emails.ts`). An empty
answer means the alert is switched off. With no usable answer within 4 seconds, the alert goes to
the platform admins, as before. The daily health check also sends the portal the list of emails.

`PORTAL_EMAIL_KEY` is set for Production only, and the portal keeps only its SHA-256. To replace
it, set a new random value, redeploy, and give the portal the new hash. Without it, alerts go to
the platform admins, and feedback stays in WonderArk only. These addresses never decide who may open the admin portal; that stays
`PLATFORM_ADMIN_EMAILS` and `platform.admins`.

## Feedback as WonderApps tickets (PLATFORM-P1-19.3)

With the same `PORTAL_EMAIL_KEY`, the live site turns each new message from **Feedback / complaints**
into a customer ticket. It sends the message's id, kind, text and time, and a link to it in Platform
Admin. It is off until someone runs, on the live database:
`update platform.feedback_settings set tickets_enabled = true;`
Set it to `false` to stop. Messages sent while it is off never become tickets, and deletions waiting
to be passed on wait too. Every day the health job checks
the connection and logs `[feedback-tickets] connection: ok`. The Privacy Policy ("What
we collect") describes this, so change both together. When someone asks us to remove a message from
the ticket system, run this with the id from its page in Platform Admin, and the next hand-over does it:
`update platform.user_feedback set ticket_state = 'forget', ticket_state_at = now() where id = '<id>' and ticket_state in ('waiting', 'sent', 'failed');`
