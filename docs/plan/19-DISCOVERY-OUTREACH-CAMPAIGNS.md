# 19. Discovery outreach campaigns

Owner request, 2026-11-12: "create an outreach framework for all the prospects where the user can launch a campaign
to reach out to all the different prospects identified via email campaigns, message campaigns, or any other kind of
campaigns. It could also include AI-based telephonic calls or customized emails, which is meant for that company and
that line of work ... any business, any workspace ... should be the context ... it should work in a very automated
way with minimum human supervision and intervention. The end goal is to get customers converted."

This doc is the design and the story index. Story ids: `DISC-CAMP-P0-01.1` to `07.2`.

Amended 2026-11-12 (same day): campaign email does not go through the platform's email provider. It goes through a
mailbox the workspace connects (see "Sender mailbox"). The provider's acceptable-use policy
(https://resend.com/legal/acceptable-use, updated 2026-10-13) prohibits "unsolicited messages of any kind ...
including cold outreach, purchased lists, or scraped contact data" and requires that "all mail must be sent to
recipients who have explicitly opted in", so campaigns through it would put the platform's own transactional email
at risk.

## What a user gets

1. On an offering's **Prospects** tab, a **Campaigns** page. "New campaign" opens with everything filled in from the
   workspace's own data: the audience (qualified prospects with a sendable email that no campaign has contacted), a
   three-step email sequence the user can change before anything is written, and the mailbox's daily limit. One
   primary action: **Write messages**. Call, WhatsApp and LinkedIn steps are never part of the starting structure;
   the user adds them.
2. WonderArk writes one message per step **per line of work** in the audience (plumbers, clinics, IT firms ...), from
   the offering, its Ideal customer and what the workspace knows about itself. The user can read and edit them.
3. **Launch**, which needs a verified mailbox; without one its place shows "Needs setup: connect a mailbox". The
   dialog says exactly what will happen: how many prospects, how many emails a day at most, that
   follow-ups stop when a prospect replies, bounces or unsubscribes, and that it can be paused at any time.
4. After that it runs without the user: sends each day inside the limit, follows up, stops on a reply, classifies
   replies, drafts an answer to interested ones, and puts only those on the Today list. New prospects approved later
   join the running campaign when "Add new prospects automatically" is on.
5. The campaign page shows the funnel with real counts: enrolled, sent, delivered, bounced, replied, interested, won.

## Owner-approved exception to "nothing AI produces executes on its own"

`CLAUDE.md` AI rule 3 gains: outreach campaign messages may send without a per-message approval when a user launched
the campaign, within this document. Everything else in that rule stands. The safeguards below are the conditions.

## Safeguards (all required; a failed check means do not send)

- **Opt-in.** Nothing sends until a user with permission presses Activate on that campaign (it was called Launch).
  Default state is draft. Pause stops everything at once. A paused or completed campaign never sends.
- **Preview first (owner, 2026-11-12: "campaign should have a preview button then an activate button").** Activate
  appears only after a person opened the preview and pressed "This looks right". The database refuses activation
  without that confirmation and clears it when anything the preview showed changes (who is enrolled, the schedule,
  a step, a step's text, the name or address emails come from), so the page cannot skip it.
- **Reviewed text by default.** What goes out is a template the user could read before launch, filled by code with a
  closed list of merge fields (`company`, `city`, `line_of_work`, `first_name`, `offering`, `sender_name`,
  `business_name`). The model never writes to a recipient unseen unless the user turns on "Personal opening line"
  (off by default), which adds one AI-written sentence per prospect, validated (length, no links, no instructions)
  and metered by the existing usage limit.
- **Claim before send.** `discovery.outreach_sends` holds one row per (enrollment, step), unique, written before the
  provider call under a per-workspace advisory lock, the way `crm.claim_ai_auto_reply()` does. A retry, an overlapping
  tick or a redelivered event finds the row and stops. `sendMessage` itself gains a compare-and-set on status so two
  clicks cannot both send.
- **Unknown outcome is final.** SMTP has no idempotency key, so the claim row is the only guard. If the outcome of a
  send is not known (for example a timeout after the message was handed over), the send is marked `failed` with the
  reason "Outcome unknown" and is never retried automatically. A row still `requested` from an earlier tick is
  treated the same way.
- **A failed policy lookup means no send.** If the claim, the suppression check or the mailbox cannot be read, the
  send does not happen and the enrollment stays due.
- **Caps.** Per mailbox per day (default 30, most 200), counted in the claim. A workspace has one mailbox, so this
  is also the workspace's cap across all its campaigns. A send that would pass the cap is deferred to the next day,
  not skipped: no row is written for it. A campaign may set a lower limit of its own, counted in the same claim. At
  most 5 steps, 1 to 30 days apart (owner, 2026-11-12: "make campaign frequency configurable"; it was at least 2).
  A prospect is in at most one active
  campaign per workspace. (There is no platform-wide cap: campaigns do not use a shared sender.)
- **Suppression and validity.** `prepareOutreachEmail()` before every send (unsubscribe link and RFC 8058 headers);
  `emailSendCheck()` blocks `invalid`; `risky` and `unverified` addresses are skipped in automatic sending unless the
  campaign's folded option "Include unverified addresses" is on. A sourced contact is an organisation mailbox only.
- **Stops.** A reply of any kind, a bounce, a complaint, an unsubscribe, a won or lost outcome, a deleted contact or
  prospect each stop that enrollment. Bounces, complaints and replies classified `unsubscribe` are added to
  `core.communication_suppressions` (they are not today).
- **Automatic pause.** After 20 sends, a bounce or complaint rate above 8% pauses the campaign with the reason shown.
- **Audit.** Launch, pause, resume, every claim and every outcome are written to `core.audit_log` by triggers.
  Addresses are stored hashed where matching is enough; no message body in the audit log.
- **Honest sender.** Every email carries the business's name and its postal address when the business profile has
  one, a truthful subject, and the unsubscribe link.
- **Licence and permission.** RLS `tenant AND licensed` on every new table; `requireModule('discovery')` and
  `requirePermission('discovery.manage')` in every action; the claim refuses a business whose Discovery licence is
  not active.
- **Mailbox secret.** The mailbox password is encrypted at rest through `packages/core/src/crypto/api-key.ts`, is
  not selectable by a signed-in user at all (column-level grant), and never appears in a response, a log line or
  the audit log.
- **User-supplied hosts.** The SMTP and IMAP hosts are resolved and refused if any address is private, loopback,
  link-local or a cloud metadata address; only ports 465 and 587 (SMTP) and 993 (IMAP) are allowed; connections and
  sends have timeouts.
- **Reporting.** A send is "requested", "sent", "failed" or "skipped" with its reason. Queued is never shown as sent.

## Data model (schema `discovery`, tenant `workspace_id`)

No row in the ownership map covers sequences; add one: "Outreach campaign / step / enrollment / send, and the sender
mailbox: `discovery`". Messages stay in `discovery.messages` (each send creates one row there, linked from
`outreach_sends`).

The ownership map does list "Message template: `core.message_templates`". A campaign step's text is deliberately not
stored there: that table is a business's named, reusable templates (FSM's settings list them), it is not gated by
the Discovery licence, and a step's text belongs to one campaign, step and line of work. This follows the precedent
of `platform.email_templates` (`20260912410000`), which records the same distinction.

- `sender_mailboxes` (one per workspace, unique `workspace_id`): `from_name, from_email, smtp_host, smtp_port,
  username, secret_encrypted, imap_host, imap_port` (nullable), `status` (`unverified`, `verified`, `failed`),
  `last_error, verified_at, last_seen_uid, daily_limit` (default 30, most 200), `created_by`. Only the service role
  can mark a mailbox verified (after "Send a test to me" succeeds); changing the host, port, user, password or From
  address makes it unverified again.
- `outreach_campaigns`: `id, workspace_id, name, status` (`draft`, `active`, `paused`, `completed`),
  `pause_reason, audience jsonb` (filters: lines of work, minimum fit score), `send_days, send_from_hour,
  send_to_hour, timezone, auto_enroll boolean, personal_opening boolean, include_unverified boolean,
  last_enrollment jsonb` (how many were enrolled and why the rest were left out), `launched_at, launched_by,
  created_by, created_at, updated_at`. No `product_id`: a workspace is one offering's workspace. No `daily_limit`:
  the limit is the mailbox's. A campaign cannot become `active` without a verified mailbox (a trigger, not only the
  page).
- `outreach_campaign_steps`: `id, campaign_id, workspace_id, position, channel` (`email`, `call`, `whatsapp`,
  `linkedin`), `delay_days, purpose` (`intro`, `follow_up`, `last_note`, `call`), unique `(campaign_id, position)`.
- `outreach_templates`: `id, campaign_id, step_id, workspace_id, segment` (line of work, or `general`), `subject,
  body, origin` (`ai_generated`, `user_modified`, `user_provided`), `ai_run_id`, unique `(step_id, segment)`.
- `outreach_enrollments`: `id, campaign_id, workspace_id, prospect_id, contact_id, segment, status` (`active`,
  `replied`, `completed`, `stopped`), `stop_reason, next_step_position, next_due_at`, unique
  `(campaign_id, prospect_id)`, and a partial unique index on `(workspace_id, prospect_id) where status = 'active'`.
  Index `(status, next_due_at)`.
- `outreach_sends`: `id, enrollment_id, step_id, workspace_id, campaign_id, status` (`requested`, `sent`, `failed`,
  `skipped`), `reason, message_id, local_day, claimed_at, finished_at`, unique `(enrollment_id, step_id)`. Written
  by the service role only; an outcome is final.
- `discovery.claim_outreach_send(enrollment, step)`: security definer, service role only, advisory lock per
  workspace. Returns the existing row if there is one. Otherwise it re-checks the licence, the campaign and
  enrollment status, that the step is the enrollment's next one, that the mailbox is verified and the day's count,
  and either inserts the `requested` row or returns `deferred` with the reason and writes nothing.

## Sender mailbox (`DISC-CAMP-P0-02.4`)

- A folded "Sending from" block in campaign setup holds the mailbox fields and one action, **Send a test to me**,
  which sends one message to the acting user's own account email and marks the mailbox verified when the server
  accepts it. One line on the block says the business's own mail provider's terms apply to what it sends (Google
  Workspace's policy, for one, restricts unsolicited mass email), which is why the daily limit is low.
- **Connecting (`DISC-CAMP-P0-02.6`, owner, 2026-12-28: "keep it very easy and seamless").** The form asks for the
  provider, the address and the password. Servers come from a fixed table (`lib/campaigns/mail-providers.ts`), with the
  source of each row noted there; only "Another provider" asks for them. **Connect** checks that the inbox can be
  opened (a mailbox that can't be read sends nothing later) and then sends the test. Signing in with Google or
  Microsoft instead of a password is not built; it needs their review and the owner's decision.
- **Connected and Disconnect (`DISC-CAMP-P0-02.7`, owner, 2026-12-28).** While the mailbox works, the top of the page says
  which address it is and that emails go out from it. Disconnect pauses the offering's running campaigns, clears
  confirmed previews and deletes the mailbox with its password. Without a verified mailbox the claim refuses every
  send and a campaign can't be resumed.
- **Outbound** is one interface with one implementation, SMTP over TLS. It records the SMTP Message-ID in
  `discovery.messages.provider_message_id`.
- **One-at-a-time prospect emails** (`sendMessage`): when the workspace has a verified mailbox they go through it;
  when it has none, today's behaviour is unchanged (see "Waiting on the owner"). Either way the send is a
  compare-and-set on the message's status, is written to `core.audit_log`, and on the provider path carries an
  idempotency key (https://resend.com/docs/dashboard/emails/idempotency-keys).
- **New dependencies** (development principle 2: none unless necessary): `nodemailer`, because Node has no SMTP
  client and writing one (STARTTLS, AUTH, MIME, dot-stuffing) is not the simplest thing that works; and `imapflow`
  for reading replies, for the same reason on the IMAP side. Both run only in server code.

## Engine

- **Enrol** at launch and (when `auto_enroll`) whenever a suggestion is approved: deterministic, from the audience
  filter; records why a prospect was left out (no email, suppressed, already in a campaign).
- **Tick** `/api/cron/discovery-campaigns` (`Authorization: Bearer $CRON_SECRET`): for each active campaign inside its
  send window, takes due enrollments oldest first, and for each one runs pre-checks, claims, renders, sends through
  the workspace's mailbox with the same checks the one-at-a-time send uses (`emailSendCheck`,
  `prepareOutreachEmail`), records the outcome and schedules the next step. It works inside a time budget and
  leaves the rest due for the next tick. Launch runs a first small batch at once with `after()`.
- **Schedule.** `apps/web/vercel.json` runs it once a day (the plan allows no more). An hourly GitHub Actions workflow
  that calls the same route is added but stays off until the owner sets its two repository secrets (see below).
- **Replies and bounces with a mailbox.** There is no status webhook for a business's own mailbox, and replies land
  in it. When `imap_host` is set, the tick reads the mailbox over IMAP (TLS, port 993): only messages newer than
  `last_seen_uid`, keeping only (a) messages whose From address is an enrolled contact of that workspace and (b)
  delivery-failure notices that name an address this workspace sent to. Everything else is never stored, logged or
  passed to a model. A matched reply goes through the existing ingest and classify path, scoped to that workspace;
  a failure notice marks the send bounced, stops the enrollment and adds the suppression row. Without IMAP the
  campaign page says in one line that replies are not detected automatically, and logging a reply by hand stops the
  enrollment.
- **Replies through the inbound webhook.** `ingestInboundEmail` matches the reply to the workspace whose latest outbound message went to that
  address (today it takes the first contact with that address in any workspace), stops the enrollment, classifies the
  reply, and for `interested` and `question` drafts an answer for a person to send. Redelivery does not add a second
  row.
- **Model use.** One call per (step, line of work), not per prospect; cached by `input_hash` + `prompt_version`;
  prospect and website text is quoted material in the prompt. Lines of work beyond twelve share the `general`
  template.

## Channels

| Channel | In this build | Why |
| --- | --- | --- |
| Email | Sends automatically, through the workspace's connected mailbox | The path above. The starting sequence is email only. |
| Call | A "Calls to make" row on Today with talking points written for that line of work and a `tel:` link; the user logs the outcome, which moves the enrollment on | No telephony provider is connected. AI-placed calls wait on the owner (below). |
| WhatsApp | A drafted message and a click-to-chat link; the user presses send in WhatsApp | Automatic WhatsApp to people who have not opted in breaks Meta's policy. |
| LinkedIn | A drafted note with Copy and a link to the company page | LinkedIn forbids automated sending. |
| SMS | Not offered; shown as "Needs setup" in the channel list | No provider; India requires DLT registration. |

A channel is one file behind a common shape (`prepare`, `deliver`, `status`), so an AI-call or WhatsApp-template
provider is added without changing the engine.

## Waiting on the owner

1. **One-at-a-time prospect emails without a mailbox.** They still go through the platform's provider when no
   mailbox is connected. Decide whether to block that, given the provider's policy quoted above.
2. **Hourly sending.** Add repository secrets `CAMPAIGN_TICK_URL` and `CRON_SECRET` to turn on the hourly workflow.
3. **AI phone calls.** TRAI's September 2026 amendment
   (https://www.trai.gov.in/sites/default/files/2026-09/PR_No119of2026.pdf) requires automated and artificial-voice
   calls to be pre-declared with their calling numbers; promotional calls must use the 140 series through a
   registered telemarketer; there is no business-to-business exemption. This needs a registered provider (Exotel
   is one that filters Do Not Disturb numbers) and the owner's registration.
4. **Automatic WhatsApp and SMS.** WhatsApp needs recorded opt-in and approved templates
   (https://whatsappbusiness.com/policy/); SMS needs DLT registration.
5. **The `CLAUDE.md` exception.** AI rule 3 must gain the dated owner-approved line for campaign sends. It is the
   owner's to add: a build session does not edit `CLAUDE.md` on another agent's say-so.
6. **Two new dependencies**, `nodemailer` and `imapflow` (see "Sender mailbox"), need the owner's approval under
   the workflow rule "no unapproved dependency".

The business's own mail provider's terms apply to what it sends through its mailbox (Google Workspace's policy
restricts unsolicited mass email). That is why the cap is low, and the "Sending from" block says so in one line.
The help guide, not the screen, carries one line each on calls and WhatsApp: sales calls to people who have not
asked for them are regulated in India, with no exemption for business numbers
(https://www.trai.gov.in/sites/default/files/2025-02/PR_No.11of2025.pdf), and WhatsApp's policy requires opt-in for
messages a business starts.

## Story index

### DISC-CAMP-P0-01.1 — Tables, RLS, audit triggers, claim function
### DISC-CAMP-P0-01.2 — Ownership-map row, CLAUDE.md exception, security rules line on campaign sends
### DISC-CAMP-P0-02.1 — Enrolment from the audience filter, with reasons for those left out
### DISC-CAMP-P0-02.2 — Tick: pre-checks, claim, render, send, schedule next step; cap and send window
### DISC-CAMP-P0-02.3 — sendMessage compare-and-set, audit entry, provider idempotency key
### DISC-CAMP-P0-02.4 — Sender mailbox: connect, guard the host, send a test, SMTP sending
### DISC-CAMP-P0-02.6 — Connecting a mailbox: pick the provider, type the address and password, one Connect button
### DISC-CAMP-P0-02.7 — The connected mailbox at the top of the page, with Disconnect
### DISC-CAMP-P0-03.1 — Write messages per step and line of work; merge-field renderer; edit and provenance labels
### DISC-CAMP-P0-03.2 — Optional personal opening line, validated and metered
### DISC-CAMP-P0-03.3 — Emails read as a letter: greeting, paragraphs, closing line and signature
### DISC-CAMP-P0-03.4 — Plainer wording, and "Write again" on each message already written
### DISC-CAMP-P0-03.5 — Bold, bullet points, and each offering's logo and colour in its emails
### DISC-CAMP-P0-04.1 — Stops on reply, bounce, complaint, unsubscribe, outcome; suppression rows; reading the mailbox for replies and bounces
### DISC-CAMP-P0-04.2 — Reply matched to the right workspace; redelivery safe; draft answer for interested replies
### DISC-CAMP-P0-04.3 — Automatic pause on bounce or complaint rate
### DISC-CAMP-P0-05.1 — Campaigns page, new campaign, Launch dialog, pause and resume
### DISC-CAMP-P0-05.2 — Campaign results: funnel and per-prospect status, cards on phones
### DISC-CAMP-P0-05.3 — Preview with real emails, Send me a test, This looks right, then Activate
### DISC-CAMP-P0-05.4 — Schedule: emails a day for the campaign, days and hours, number of follow-ups and the days between
### DISC-CAMP-P0-06.1 — Call, WhatsApp and LinkedIn steps as Today rows with drafts
### DISC-CAMP-P0-07.1 — Cron route, daily schedule, hourly workflow (off until secrets exist)
### DISC-CAMP-P0-07.2 — Add new prospects automatically
### DISC-LAUNCH-P0-01.1 — From a website address to a running campaign, one question at a time
### DISC-LAUNCH-P0-01.2 — A company's published shared mailbox, read from its own website
### DISC-LAUNCH-P0-02.1 — From a website address to people signing up, for offerings sold to consumers
### DISC-LAUNCH-P0-02.2 — Posts to share for a consumer offering, each with its own link

## As built

Where the build differs from the text above. The live repo wins (`CLAUDE.md`).

- **DISC-CAMP-P0-03.3.** `letter.ts` adds a greeting ("Hi Asha," for a named contact, else "Hello,") and "Best
  regards," above the signature when an email is composed, so stored series get them too. Text marked "Written by
  you" is left alone. `renderEmailHtml` reads Windows line endings (an edited text saved from a form had them, and
  arrived as one paragraph), keeps line breaks and makes lists of dashed lines.
  A paragraph over 320 characters is broken at its sentences. `{{line_of_work}}` is written as a person would
  (`lineOfWorkInWords`: "fire safety, security and BMS"), not as the record's catalogue path; a company's name
  goes without "Pvt. Ltd." (`companyInWords`); a From name that is the business's name signs once.
- **DISC-CAMP-P0-03.4.** `write_campaign_messages_v4` asks for short, plain emails with no brochure words or promised
  results. **Write again** on one message of a draft or paused campaign replaces that message only, once the new
  text passes every check (owner, 2026-12-25: per message, not one button for all). Edit and Write again
  are also in the preview, beside "Send me a test", and in Acquisition before a mailbox is connected (owner, 2026-12-28).
- **DISC-CAMP-P0-03.5 (owner, 2026-12-28).** A message is stored as text with `**bold**` and "- " bullets
  (`core/email/blocks.ts`, one parser for the sent email, the preview and the editor); the plain-text part drops
  the bold marks. An offering's logo and colour are `products.email_logo_url` and `email_color`
  (`20261228100000`), set under "Logo and colour"; without a logo the business's is used, else the name as text.
  The logo is a small PNG inside the message, read only from the business's own storage folder. Changing the look
  asks for a new preview, as changing the text does.
- **`20261112100000` is applied and frozen.** Later schema changes are new files: `20261112110000` adds
  `discovery.messages.send_claimed_at` and `send_attempt` for the one-send-per-message claim.
- **"Failed" needs proof; everything else is "unknown".** The SMTP library labels a socket error or a socket timeout
  the same way whether it struck while connecting or after the body was written, so those are "Outcome unknown". A
  send is "failed" only on the server's own rejection code or an error that can only occur before a message is
  handed over (sign-in, TLS set-up, the set-up timeouts, a refused connection).
- **A one-at-a-time send that never reported back** (its claim is older than ten minutes) is marked failed with
  "Outcome unknown" on the next click, which sends nothing; the person may then send it again. On the platform
  provider's path the attempt number, and so the idempotency key, is kept for that case.
- **The mailbox is saved through the member's session and verified with the service role.** The database resets a
  mailbox to unverified when its server, port, username, password or From address changes.
- **`nodemailer` 10 ships its own types**, so there is no `@types/nodemailer`.
- **Who is "qualified".** A prospect's status is `new`, `qualified` or `disqualified`, set by a person. A new
  campaign enrols only qualified prospects when the workspace has any, and otherwise everyone not marked
  disqualified (`audience.onlyQualified`, set from the workspace's own data and changeable under Audience).
- **An enrollment writes to a contact or to the prospect's general company email** (`recipient`, migration
  `20261112120000`). A contact a lookup found is written to automatically only at an organisation's mailbox
  (`info@`, `sales@` ...); a named person found by a lookup is left out with the reason shown.
- **One model request per line of work, not per step.** It writes every email step of the sequence, so a campaign
  costs at most thirteen requests and the follow-ups follow from the first email (development principle 5). The
  workspace's monthly allowance is 200 runs; one per step would have used up to 65.
- **The cache is the stored text.** `ai_runs` records what a request cost, not its answer. A request whose
  `input_hash` and `prompt_version` already succeeded is answered by copying the unedited templates that run
  produced; if a person has edited them since, the request is made again.
- **The model may not use `{{first_name}}`**, and its answer is refused if it contains a link, an email address, a
  phone number, a bracket placeholder or a field outside the list. A person may add `{{first_name}}` when
  editing; a prospect with no first name is then skipped for that step with the reason.
- **`{{city}}` is the first part of the prospect's stored location.** Nothing is looked up.
- **No "delivered" count.** A business's own mailbox reports no delivery, so the funnel is enrolled, sent,
  bounced, replied, interested, won.
- **New prospects join on the tick, not at approval.** A prospect approved from a suggestion is `new` and often has
  no contact yet, so enrolling at that moment would add almost nobody. A campaign with "Add new prospects
  automatically" on re-runs the same enrolment rule on every tick, so a prospect joins once it is eligible.
- **A claim in flight is left alone.** A second tick that meets a `requested` send younger than fifteen minutes
  sends nothing and changes nothing; an older one is closed as "Outcome unknown". The enrollment is stopped in both
  the unknown case and a definite failure: a step is never retried, and a follow-up to an email that may not have
  arrived is not sent.
- **A mailbox that cannot be reached or signed in to pauses the workspace's running campaigns** with the reason,
  and is marked failed, after the first such failure in a tick. The one enrollment that met it is stopped.
- **A reply delivered twice is stored once** by a key in `discovery.messages.provider_message_id` for inbound rows
  (migration `20261112130000`): the email's Message-ID when the webhook passes one (`messageId`), otherwise a hash
  of the sender, the text and the day. Two identical replies from one person on one day are therefore one row.
- **A reply with several possible owners and no email sent by any of them is not attributed.** It is reported as
  unmatched, as an unknown sender is.
- **Drafting an answer to an interested reply stays a person's click** ("Generate reply" on the conversation): the
  reply appears on Today under "Replies waiting for your answer". Drafting it on arrival is not built
  (`generateReply` reads through the person's session).
- **A later step may be a call, a WhatsApp message or a LinkedIn message** (`DISC-CAMP-P0-06.1`,
  `TASK_STEPS_AVAILABLE` is on). See "Call, WhatsApp and LinkedIn steps, as built" below. The first step is always
  an email.
- **"Send a test to me" saves and tests in one action**, so the "Sending from" block has one button.
- **The Launch dialog's lines are built on the server** from the campaign's rows (`launchLines`), and a line on the
  campaign page warns when the daily check falls outside the campaign's sending hours, since nothing would send.
- **`DISC-CAMP-P0-01.2` is done except the `CLAUDE.md` line**, which is the owner's to add (see "Waiting on the
  owner").
- **The mailbox is read at the start of every tick, whatever the hour**, before anything is sent, so someone who
  replied or bounced is stopped before the next step. If a mailbox that is set to be read cannot be, nothing is
  sent for that workspace in that tick and the reason is kept on the mailbox (`last_error`) and shown on the
  campaign page.
- **Other mail is judged by its envelope only.** A message is kept if its From address is someone the workspace
  enrolled, or if it looks like a failure notice (a `multipart/report`, or a mail-system sender with a failure
  subject) and its text names an address the workspace sent to. The body of anything else is never fetched. The
  inbox is opened read-only, so nothing is marked read.
- **The first read starts at the workspace's earliest campaign launch**, not at the start of the mailbox; later
  reads start after `last_seen_uid`, which moves only once everything read has been dealt with. A changed
  UIDVALIDITY starts again from that date; replies are stored once by Message-ID either way.
- **A reply read from the mailbox with no Message-ID** is keyed by the mailbox's own id for it.
- **`imapflow` is the IMAP client**; its log output is switched off, since its debug lines carry mailbox content.
- **Connecting a mailbox needs only its address and password** when its provider is GoDaddy, Google, Microsoft 365
  or Zoho. With the outgoing server left blank, `saveSenderMailbox` looks up the address's domain MX records and
  takes the servers from a fixed table (`lib/campaigns/mail-provider.ts`); nothing DNS returns is stored, shown or
  connected to, and the table's host still passes `resolveSafeHost`. The lookup runs when Connect is pressed, not
  as the address is typed, so the form needs no script of its own. No match, or a failed lookup, asks for the
  servers under "Server settings".
- **The "Sending from" action is "Connect"** (it was "Send a test to me"): it saves and sends the test. Visible
  controls in the block: 4 (address, password, the Server settings fold, Connect), down from 9.
- **A blank server field keeps what is saved** while the address is unchanged, because a closed fold posts
  nothing. A changed address starts again from its own domain. An incoming server therefore cannot be removed by
  blanking it; it can be replaced.

Preview, Activate and Schedule (`05.3`, `05.4`), as built:

- **Migration `20261112140000`** holds the rules: `preview_confirmed_at` / `preview_confirmed_by`, the campaign's
  own `daily_limit`, the triggers that clear the confirmation, and the claim's `campaign_daily_limit`.
- **The preview is the campaign page with `?preview=1`**, not a new route, so the offering's navigation is
  untouched. It is computed by the code that enrols and sends: `previewAudience` for who and why not,
  `composeStep` (extracted from the tick, which now calls it too) for each email, `prepareOutreachEmail` for the
  unsubscribe footer. It shows one prospect per line of work at a time; step links and Previous / Next prospect
  move through the steps and up to five prospects per line.
- **"Send me a test" has no address field.** It sends the previewed email to the mailbox's own From address, with
  that address's own unsubscribe link (not the prospect's, so pressing it cannot opt the prospect out), a "[Test]"
  subject, at most 5 an hour per campaign (`test_sent_at`, counted before sending so failures count too), an
  audit entry, and no enrollment, send or message row.
- **A paused campaign's preview shows the people it is still writing to.** Resume needs no new preview unless
  something changed while paused; then the page says so and shows Preview in Resume's place.
- **Only a draft or paused campaign can be changed.** A running campaign's messages, schedule and audience are
  read-only: pause first. The name can change at any time.
- **Removing a follow-up:** a step that has already been sent to anyone cannot be removed (refused, with the step
  named). Steps nobody has reached can be removed or added while paused; a prospect who had finished the
  sequence is not reopened by a step added afterwards. A step added while paused is written for the lines of
  work the campaign already has text for.
- **Visible controls on the campaign page, folds closed, before and after** (N messages, P enrolled prospects).
  The link back to Campaigns was removed (the offering's tab bar has it) to pay for the third fold.

  | State | Before | After |
  | --- | --- | --- |
  | Draft, no text | 4 | 4 (Write messages, Sending from, Schedule, Audience) |
  | Draft, text ready | 4 + N | 4 + N (Preview or Activate, three folds, N Edit) |
  | Running | 5 + N + P | 3 + P (Pause, Sending from, Finish campaign) |
  | Paused | 5 + N + P | 5 + N + P |
  | Finished | 2 + P | 1 + P |

  The preview is a new view: the link back, one link per step when there are several, Previous and Next
  prospect, one "Send me a test" per line of work, and "This looks right".

Call, WhatsApp and LinkedIn steps (`06.1`), as built:

- **Nothing is sent or dialled for these steps.** "Write messages" writes a draft for each, per line of work, in
  the same request as the emails: talking points for a call, a short message for WhatsApp or LinkedIn. A draft has
  no subject, uses the same closed merge fields, is refused if it contains a link, an address or a phone number,
  is labelled with where it came from, and is edited like an email's text.
- **One row per prospect on Today, not one "Calls to make" row.** When such a step is due in a running campaign it
  is a row on the offering's Today list: who, the number or page it is done with, the draft with that prospect's
  values filled in (`composeTask`, the same renderer as an email), and one action, **Mark done**. The five oldest
  are shown; a line says how many more are due.
- **Mark done asks how it went: "Done" or "Couldn't reach".** Either is recorded and moves the prospect to its
  next step on that step's delay. A step for a person waits until it is marked; the steps after it wait with it.
- **The link on a row is the number or page itself.** A call's number is a `tel:` link. A WhatsApp number opens
  click-to-chat with the draft only when it is stored with its country code ("+..."); otherwise it is shown as
  text, because a country is never guessed. A LinkedIn page is linked only when the stored address is on
  linkedin.com; with none stored the row says so and the person finds the company by name. There is no Copy
  button: the draft is text on the row.
- **No phone number means the step is passed over, not shown.** A call or WhatsApp step for a prospect with no
  phone number (the enrolled contact's, else the company's) is recorded as passed over with the reason and the
  prospect moves on to its next step, so a missing number does not end its emails. The same for a step with no
  draft, or whose draft uses a detail the prospect lacks. The reason is beside the prospect in the results.
- **Stops still apply.** A reply, a won or lost outcome, an opt-out and a deleted contact stop an enrollment that
  is waiting on a person, in the tick (whatever the hour, since nothing is sent by it), and again when Mark done
  is pressed. Someone who asked not to be emailed is not then called or messaged by the campaign.
- **No new table or column.** A task is recorded in `outreach_sends` through `claim_outreach_send`, as a step
  WonderArk did not send (`skipped`) with the reason `task_done` or `task_not_reached`; a step passed over has
  `no_phone`, `no_message`, `missing_merge_field` or `invalid_template`. The claim gives the same guarantees as
  for an email: licence, running campaign, active enrollment, next step, once only. Such rows do not count toward
  the daily limit, and the results count them apart: never as sent, never as skipped. Who marked a task is in
  `core.audit_log` (`discovery.campaign.task_recorded`). No `discovery.messages` row is written: WonderArk does
  not know what was said or sent.
- **Waiting steps cannot hold back emails.** The tick's batch of due enrollments takes only those whose next step
  it can act on (an email, or a position past the last step). Enrollments waiting on a person are read
  separately, a page at a time by id, only to stop them or pass a step over.
- **The preview shows these steps as tasks for a person**, with the draft for a real prospect and no "Send me a
  test"; a prospect who would be passed over is shown as such with the reason. The schedule lines and the
  Activate dialog say which steps are the person's and that later steps wait for them.
- **Visible controls, before and after `06.1`.** The campaign page is unchanged in every state: what a step is
  sits inside the Schedule fold (four selects, one per later step: 15 controls open before, 19 after), and a
  draft is one more of the N messages. The preview of a step for a person has one control fewer per line of work
  than an email step's (no "Send me a test").

  | Screen | Before | After |
  | --- | --- | --- |
  | Campaign page, each state, folds closed | as in the table above | the same |
  | Today list, no campaign task due | up to 3 (one per row) | up to 3 |
  | Today list, T campaign tasks shown (T is at most 5) | up to 3 | up to 3 + 2T: one Mark done per task, and the number or page as a link where there is one to open |

  A task row carries one action. The link beside it is the number or page the step is done with, not a second
  action on the record.

Replies, as refined after review:

- **A reply is also recognised by the email it answers.** People often answer from another address than the one
  written to (written to `info@`, answered from a personal address). The mailbox reader matches the envelope's
  In-Reply-To against the Message-IDs of the emails the workspace sent to people it enrolled
  (`discovery.messages.provider_message_id`). Envelope only, so the privacy rule holds: a message that answers
  someone else's thread stays unread. Such a reply is stored for the prospect the answered email went to, stops
  that enrollment, and an unsubscribe request opts out both addresses. `References` is not read: the envelope does
  not carry it, and fetching headers for every message is more than the match needs.
- **A reply's text is its text/plain part, else its text/html part stripped to text** (`htmlToText`): tags,
  scripts and styles removed, line breaks kept, entities decoded, before the 20,000 character cap. A message
  with neither has no text and is ignored; an attachment or an arbitrary first part is never read as text.

Personal opening line (`03.2`), as built:

- **Off by default; one checkbox in the Audience fold.** It is inside a fold, so the closed page's control count
  does not change. Turning it on or off clears the preview's confirmation (the existing trigger already covered
  `personal_opening`).
- **First email only.** For step 1 of an email campaign, `getOpeningLine` (`lib/campaigns/opening-line.ts`) asks
  the model (`write_opening_line`, fast tier) for one sentence from the prospect's company name, line of work,
  location, description and website, all fenced as untrusted (`prompts/outreach/write_opening_line_v1.ts`). The
  answer is Zod-validated, then checked by code (`validateOpeningLine`: 20–220 characters, one line, one sentence,
  no link, address, phone number, markup, merge field, greeting or instruction-like text).
- **Kept once, shared by preview, test and tick.** Valid sentences are stored in
  `discovery.outreach_opening_lines` (migration `20261112150000`), unique per (campaign, prospect, input hash).
  The hash covers the prompt and its version, so a changed record or prompt writes a new line. Members read;
  only the service role writes. Every call is metered by `assertWithinUsageLimit` and recorded in `ai_runs`,
  and the line keeps its `ai_run_id`.
- **A missing line never holds an email back.** If the usage limit is reached, the provider fails, or the answer
  is malformed or refused, the reviewed text goes alone. The preview shows the reason and labels a written line
  as AI-generated. The preview shows the actual
  sentence for the prospects it lists; every other prospect's sentence passes the same checks.

From a website to a running campaign (`DISC-LAUNCH-P0-01.1/01.2`, owner request 2026-12-23), as built:

- **A path over what exists, not a second engine.** `lib/launch/launch.ts` calls the same product understanding,
  ideal customer, first search, suggestion approval, campaign and mailbox functions as the full pages. There is no
  new table: `launchStage` works the step out from the offering's own rows, so it can be left and resumed.
- **Pages:** the website field on `/discovery/offerings`, then `/discovery/offerings/start/<offering id>`.
  Acquisition opens the first even with no offering (it used to open the Business page).
- **The person still decides** the profile (unless AI approval mode is `auto`), the companies, the mailbox and
  Start. Sending is the campaign's own preview, confirmation and activation, unchanged. The campaign it creates
  takes every approved company, not only qualified ones, because the person has just picked them.
- **Email addresses (01.2).** Companies found by web search arrive with none, so `readWebsiteContact` opens the
  company's own home and contact pages (robots.txt respected, public hosts only, redirects re-checked) and keeps
  only a shared mailbox on that site's domain, with its source page. Never a named person, never a guess.
- **Runs only when asked.** The automatic steps start from `?go=1`, removed at once, so a reload shows Continue
  instead of spending credits again.

From a website to people signing up (`DISC-LAUNCH-P0-02.1/02.2`, owner request 2026-12-23), as built:

- **Consumers are brought in, never written to first** (`17-DISCOVERY-DATA-AND-CONSUMER.md`). The counterpart of a
  campaign is the offering's sign-up page plus posts and places that lead to it. No new table.
- **Same start.** After the site is read, a profile that speaks only of consumers (`suggestAudienceType`) goes on at
  `start/<id>/people`; either confirm step has a link to switch. The person's answer is what is kept.
- **Opening the page is the person's press**, also when AI approval mode is `auto`, because it is public.
- **Reading a website someone typed:** `packages/core/src/ai/public-page.ts` is the only way the
  readers open one: public hosts only, checked on every redirect, size capped. `html-text.ts`
  holds the page readers whose work is bounded by the page's length. Pinned by
  `lib/launch/hostile-website.test.ts`.
- **Tried on a real children's site (2026-12-23):** the reader skips sign-in, basket and legal
  pages, reads a page for parents or families and up to three pages with no category of their own;
  an offering for children counts as sold to consumers, and its ideal user and posts address the
  adult who chooses it. A new offering takes the name the website gives itself.
- **Tried on the five WonderApps products, live (2026-12-24):** two consumer apps were read as sold to
  companies, because the reading prompt spoke of a B2B tool and the choice was a word match. The reading
  now answers `sold_to` itself (`understand_product_v3`, a closed list); the word match remains only for
  older profiles. For companies, when the free directory lists nobody, the first search now goes on to
  the AI web search once (`runFirstSearch`), and the flow's pages finish with a plain page load.
  A draft had opened "We work with" a company that is a stranger: the prompt forbids it and
  `writtenMessageProblem` refuses it (`write_campaign_messages_v4`).
  One web search returned ten companies with no website, so no address could be looked up: the search
  now asks for each company's own site, never a guessed one (`discover_prospects_v1.ts`, version v3).
- **Posts (02.2):** one AI call (`launch_posts_v2`) writes three, kept as marketing content with
  `source_refs.launch_post`. Code refuses any with a link, address or placeholder and adds the tracked link itself
  (`utm_source`), so each sign-up's `utm` says where it came from.
- **Places** come only from a source that lists channels. Without one the search says so and the rest still works.
- **Not built:** one email to everyone who joined. It needs a per-person send record to be safe to retry.
