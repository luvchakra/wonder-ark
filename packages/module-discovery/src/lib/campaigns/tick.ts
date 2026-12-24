import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient as createCoreAdminClient } from "@cofounderai/core/db/admin";
import { renderEmailHtml, renderEmailText } from "@cofounderai/core/email/render";
import { prepareOutreachEmail } from "@cofounderai/core/privacy/suppression";
import { createAdminClient } from "../../db/admin";
import { getBusiness, getBusinessIdForWorkspace, getProduct, getWorkspace, listWorkspaceIdsForBusiness } from "../tenancy/queries";
import { enrolAudience, getCampaignDetail, type CampaignDetail } from "./campaigns";
import type { ImapDeps } from "./imap";
import { syncMailboxInbox } from "./inbox";
import { loadMailboxForSending, type SendingMailbox } from "./mailbox";
import { addressOf, composeStep, type StepRecipient } from "./compose";
import { OUTCOME_UNKNOWN_REASON, sendViaSmtp, type SmtpDeps } from "./smtp";
import { getOpeningLine, openingProspect, type OpeningDeps } from "./opening-line";
import { STOP_REASON } from "./stops";
import { resolveTaskStates, type TaskItem } from "./tasks";
import { isTaskChannel, type Campaign, type CampaignStep, type Enrollment } from "./types";

/**
 * DISC-CAMP-P0-02.2 / 04.1 / 04.3 / 07.2: the tick, the only code that sends a campaign
 * email. It runs with the service role from the cron route and, for a first small
 * batch, straight after Activate.
 *
 * For each active campaign inside its sending hours it takes the enrollments that are
 * due, oldest first, and for each one: checks whether it should stop, checks the
 * address, fills the template, claims the send, sends it through the workspace's
 * mailbox, records what happened and schedules the next step.
 *
 * The rules, every one enforced here or in the claim, not left to the page:
 *  - **Nothing sends without a claim.** `discovery.claim_outreach_send()` is the gate:
 *    it re-reads the licence, the campaign's and the enrollment's status, the mailbox and
 *    the day's count under a lock, and a step already claimed is never claimed again. So
 *    a paused campaign sends nothing, two overlapping ticks send one email, and the
 *    daily limit holds across campaigns.
 *  - **A check that cannot be made means no send.** If the opt-out list, the claim or the
 *    mailbox cannot be read, the enrollment is left due and nothing is sent.
 *  - **Nothing broken is sent.** A template with a field that has no value for this
 *    prospect is not rendered; the step is recorded as skipped with the reason and the
 *    enrollment stops.
 *  - **Unknown is final.** If the outcome of a send is not known, or a claim older than
 *    fifteen minutes never got an outcome, the send is recorded as failed with "Outcome
 *    unknown" and the enrollment stops. It is never retried here.
 *  - **Stops.** A reply, a won or lost outcome, a deleted contact, an address that is
 *    invalid or on the opt-out list each stop the enrollment before anything is sent.
 *  - **Automatic pause.** After 20 sent emails, a campaign whose bounces and complaints
 *    pass 8% is paused with the reason.
 *  - A mailbox that cannot be reached or signed in to pauses the business's running
 *    campaigns, with the reason, instead of failing every prospect in turn.
 *  - **A step for a person is never sent** (DISC-CAMP-P0-06.1). A call, WhatsApp or
 *    LinkedIn step waits on the Today list until someone marks it done. Enrollments
 *    waiting there are not in the batch of emails to send, so however many are waiting
 *    they cannot hold back an email that is due. The tick only tidies them: it stops
 *    the ones whose follow-ups have stopped and passes over a step a prospect has
 *    nothing to do it with, recording the reason.
 *
 * It works inside a time budget and leaves the rest due for the next tick.
 */

export const TICK_BUDGET_MS = 45_000;
export const AUTO_PAUSE_MIN_SENDS = 20;
export const AUTO_PAUSE_RATE = 0.08;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A claim this old with no outcome is no longer "another tick still sending". */
export const STALE_CLAIM_MS = 15 * 60 * 1000;
const DUE_BATCH = 200;
/** How many enrollments waiting on a person are read at a time. */
const TASK_PAGE = 100;
/** `next_step_position` runs from 1 to one past the last of at most five steps. */
const POSITIONS = [1, 2, 3, 4, 5, 6];

export type TickSummary = {
  campaigns: number;
  sent: number;
  failed: number;
  skipped: number;
  /** Left due: the daily limit, a check that could not be made, outside the hours. */
  deferred: number;
  /** Replies and bounces read from the workspaces' own mailboxes in this tick. */
  repliesRead: number;
  bouncesRead: number;
  stopped: number;
  completed: number;
  enrolled: number;
  /** DISC-CAMP-P0-06.1: call, WhatsApp and LinkedIn steps waiting for a person. */
  tasksWaiting: number;
  paused: string[];
  outOfTime: boolean;
};

export type TickOptions = {
  now?: Date;
  budgetMs?: number;
  /** Only this campaign: the first batch after Activate. */
  campaignId?: string;
  /** At most this many sends: the first batch after Activate is small. */
  maxSends?: number;
  smtp?: SmtpDeps;
  imap?: ImapDeps;
  /** DISC-CAMP-P0-03.2: tests replace the AI call; the rest of the path is the real one. */
  openingDeps?: OpeningDeps;
};

/** Whether `now` falls on one of the campaign's days, inside its hours, in its timezone. */
export function inSendWindow(campaign: Pick<Campaign, "send_days" | "send_from_hour" | "send_to_hour" | "timezone">, now: Date): boolean {
  const read = (timeZone: string) =>
    new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", hour: "numeric", hourCycle: "h23" }).formatToParts(now);
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = read(campaign.timezone);
  } catch {
    parts = read("UTC");
  }
  const weekday = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(parts.find((part) => part.type === "weekday")?.value ?? "") + 1;
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  return campaign.send_days.includes(weekday) && hour >= campaign.send_from_hour && hour < campaign.send_to_hour;
}

type WorkspaceContext = {
  db: SupabaseClient;
  core: SupabaseClient;
  businessId: string;
  brandName: string;
  offeringName: string;
  businessName: string;
  websiteUrl: string | null;
  mailbox: SendingMailbox;
  now: Date;
  smtp?: SmtpDeps;
  openingDeps?: OpeningDeps;
};

type EnrollmentOutcome =
  | { kind: "sent" | "failed" | "skipped" | "stopped" | "completed" | "waiting" }
  | { kind: "deferred"; reason: string; stop?: "workspace" | "campaign" }
  | { kind: "mailbox_failed"; reason: string };

async function updateEnrollment(db: SupabaseClient, id: string, patch: Record<string, unknown>) {
  const { error } = await db.from("outreach_enrollments").update(patch).eq("id", id);
  if (error) throw error;
}

const stopEnrollment = (db: SupabaseClient, id: string, status: "replied" | "stopped", reason: string) =>
  updateEnrollment(db, id, { status, stop_reason: reason.slice(0, 200), next_due_at: null });

/** Moves an enrollment on after a step: to the next step when it is due, or completed. */
async function advance(db: SupabaseClient, enrollment: Enrollment, step: CampaignStep, steps: CampaignStep[], now: Date) {
  const next = steps.find((entry) => entry.position === step.position + 1);
  await updateEnrollment(
    db,
    enrollment.id,
    next
      ? { next_step_position: next.position, next_due_at: new Date(now.getTime() + next.delay_days * DAY_MS).toISOString() }
      : { status: "completed", next_step_position: step.position + 1, next_due_at: null },
  );
}

type ClaimRow = { id: string | null; status: string; reason: string | null; created: boolean };

async function claim(db: SupabaseClient, enrollmentId: string, stepId: string, skipReason: string | null): Promise<ClaimRow | null> {
  const { data, error } = await db.rpc("claim_outreach_send", { p_enrollment_id: enrollmentId, p_step_id: stepId, p_skip_reason: skipReason });
  if (error) {
    console.error("A campaign send could not be claimed:", error.message);
    return null;
  }
  const row = (Array.isArray(data) ? data[0] : data) as ClaimRow | undefined;
  return row ?? null;
}

/** Records a step that must not be sent, with why, and stops the enrollment. */
async function skipAndStop(ctx: WorkspaceContext, enrollment: Enrollment, step: CampaignStep, code: string, reason: string): Promise<EnrollmentOutcome> {
  const row = await claim(ctx.db, enrollment.id, step.id, code);
  if (!row) return { kind: "deferred", reason: "policy_check_failed" };
  if (row.status === "deferred") return deferred(row.reason ?? "deferred");
  await stopEnrollment(ctx.db, enrollment.id, "stopped", reason);
  return { kind: "skipped" };
}

function deferred(reason: string): EnrollmentOutcome {
  // The mailbox's limit, the licence and the mailbox concern every campaign of the
  // workspace; a campaign's own limit (DISC-CAMP-P0-05.4) or status only that campaign.
  const stop =
    reason === "daily_limit" || reason === "not_licensed" || reason === "mailbox_not_verified"
      ? "workspace"
      : reason === "campaign_not_active" || reason === "campaign_daily_limit"
        ? "campaign"
        : undefined;
  return { kind: "deferred", reason, stop };
}

async function processEnrollment(ctx: WorkspaceContext, detail: CampaignDetail, enrollment: Enrollment): Promise<EnrollmentOutcome> {
  const { db, now } = ctx;
  const { campaign, steps, templates } = detail;
  const step = steps.find((entry) => entry.position === enrollment.next_step_position);
  if (!step) {
    await updateEnrollment(db, enrollment.id, { status: "completed", next_due_at: null });
    return { kind: "completed" };
  }

  const { data: prospect, error: prospectError } = await db
    .from("prospects")
    .select("id, company_name, industry, location, outcome, company_email, description, website")
    .eq("id", enrollment.prospect_id)
    .maybeSingle();
  if (prospectError) throw prospectError;
  if (!prospect) return { kind: "stopped" };
  if (prospect.outcome !== "open") {
    await stopEnrollment(db, enrollment.id, "stopped", `Marked ${prospect.outcome}`);
    return { kind: "stopped" };
  }

  // A reply since they were enrolled stops the follow-ups, however it was recorded.
  const { data: reply, error: replyError } = await db
    .from("messages")
    .select("id")
    .eq("prospect_id", enrollment.prospect_id)
    .eq("direction", "inbound")
    .gte("created_at", enrollment.created_at)
    .limit(1)
    .maybeSingle();
  if (replyError) throw replyError;
  if (reply) {
    await stopEnrollment(db, enrollment.id, "replied", STOP_REASON.replied);
    return { kind: "stopped" };
  }

  // A call, WhatsApp or LinkedIn step is done by a person from a draft; the tick waits.
  if (step.channel !== "email") return { kind: "waiting" };

  let contact: StepRecipient["contact"] = null;
  if (enrollment.recipient === "contact" && enrollment.contact_id) {
    const { data, error } = await db.from("contacts").select("id, email, first_name, email_status").eq("id", enrollment.contact_id).maybeSingle();
    if (error) throw error;
    contact = data;
  }
  const recipient: StepRecipient = {
    prospect: prospect as StepRecipient["prospect"],
    contact,
    recipient: enrollment.recipient,
    segment: enrollment.segment,
  };
  const toEmail = addressOf(recipient);

  // The opt-out list, and the unsubscribe link every email carries. If it cannot be
  // read, nothing is sent and the enrollment stays due.
  let compliance: Awaited<ReturnType<typeof prepareOutreachEmail>> | null = null;
  if (toEmail) {
    try {
      compliance = await prepareOutreachEmail(ctx.businessId, toEmail, ctx.core);
    } catch (error) {
      console.error("The opt-out list could not be checked, so a campaign email was not sent:", error instanceof Error ? error.message : error);
      return { kind: "deferred", reason: "policy_check_failed" };
    }
  }

  // DISC-CAMP-P0-03.2: the personal opening, for the first email only, when the campaign
  // has it on. Without a valid one the reviewed text goes alone.
  const opening =
    campaign.personal_opening && step.position === 1 && toEmail && compliance && !compliance.suppressed
      ? await getOpeningLine(
          db,
          {
            workspaceId: enrollment.workspace_id,
            campaignId: campaign.id,
            prospectId: prospect.id,
            offeringName: ctx.offeringName,
            businessName: ctx.businessName,
            prospect: openingProspect(prospect),
          },
          ctx.openingDeps,
        )
      : null;

  // The same function the preview uses: what this step's email is, or why there is none.
  const composed = composeStep({
    opening: opening?.ok ? opening.line : null,
    campaign,
    step,
    templates,
    recipient,
    suppressed: compliance?.suppressed === true,
    sender: { fromName: ctx.mailbox.fromName, offeringName: ctx.offeringName, businessName: ctx.businessName },
  });
  if (!composed.ok) {
    // No one to write to: there is no send to record, the enrollment just stops.
    if (composed.code === "no_email" || composed.code === "contact_deleted") {
      await stopEnrollment(db, enrollment.id, "stopped", composed.reason);
      return { kind: "stopped" };
    }
    return skipAndStop(ctx, enrollment, step, composed.code, composed.reason);
  }
  if (!compliance || compliance.suppressed) return { kind: "deferred", reason: "policy_check_failed" };
  const rendered = composed;

  const row = await claim(db, enrollment.id, step.id, null);
  if (!row) return { kind: "deferred", reason: "policy_check_failed" };
  if (row.status === "deferred") return deferred(row.reason ?? "deferred");
  if (!row.created) {
    // Claimed by an earlier or an overlapping tick: this one sends nothing for it.
    if (row.status === "requested") {
      const { data: existing, error: readError } = await db.from("outreach_sends").select("claimed_at").eq("id", row.id).maybeSingle();
      if (readError) throw readError;
      const age = existing?.claimed_at ? now.getTime() - new Date(existing.claimed_at as string).getTime() : 0;
      // A recent claim is another tick still sending: leave it alone.
      if (!(age > STALE_CLAIM_MS)) return { kind: "deferred", reason: "in_flight" };
      // An old claim with no outcome is a send whose outcome is not known. It is closed
      // as such and never sent again.
      const { error } = await db.from("outreach_sends").update({ status: "failed", reason: "Outcome unknown" }).eq("id", row.id).eq("status", "requested");
      if (error) throw error;
      await stopEnrollment(db, enrollment.id, "stopped", STOP_REASON.outcomeUnknown);
      return { kind: "failed" };
    }
    // The outcome was recorded but the enrollment was not moved on.
    if (row.status === "sent") await advance(db, enrollment, step, steps, now);
    else await stopEnrollment(db, enrollment.id, "stopped", "A step could not be sent");
    return { kind: "stopped" };
  }

  const finish = async (status: "sent" | "failed", reason: string | null, messageId: string | null) => {
    const { error } = await db.from("outreach_sends").update({ status, reason, message_id: messageId }).eq("id", row.id);
    if (error) throw error;
  };

  const { data: message, error: messageError } = await db
    .from("messages")
    .insert({
      workspace_id: enrollment.workspace_id,
      prospect_id: enrollment.prospect_id,
      contact_id: contact?.id ?? null,
      channel: "email",
      direction: "outbound",
      subject: rendered.subject,
      content: rendered.body,
      status: "approved",
      send_claimed_at: now.toISOString(),
    })
    .select("id")
    .single();
  if (messageError || !message) {
    // Nothing was sent. The claim is closed as failed so the step is not left open.
    await finish("failed", "The message could not be recorded, so it was not sent", null);
    await stopEnrollment(db, enrollment.id, "stopped", "A step could not be sent");
    return { kind: "failed" };
  }

  const result = await sendViaSmtp(
    ctx.mailbox.connection,
    {
      fromName: ctx.mailbox.fromName,
      fromEmail: ctx.mailbox.fromEmail,
      to: composed.to,
      subject: rendered.subject,
      headers: compliance.headers,
      text: renderEmailText(rendered.body, compliance.unsubscribeUrl),
      html: renderEmailHtml({
        brandName: ctx.brandName,
        body: rendered.body,
        websiteUrl: ctx.websiteUrl,
        replyToEmail: ctx.mailbox.fromEmail,
        unsubscribeUrl: compliance.unsubscribeUrl,
      }),
    },
    ctx.smtp,
  );

  if (result.status === "sent") {
    const conversationId = await openConversation(db, enrollment, contact?.id ?? null, now);
    const { error } = await db
      .from("messages")
      .update({ status: "sent", sent_at: now.toISOString(), provider_message_id: result.messageId, conversation_id: conversationId, failure_reason: null })
      .eq("id", message.id);
    if (error) throw error;
    await finish("sent", null, message.id as string);
    await advance(db, enrollment, step, steps, now);
    return { kind: "sent" };
  }

  const reason = result.status === "unknown" ? OUTCOME_UNKNOWN_REASON : result.reason;
  const { error: failError } = await db.from("messages").update({ status: "failed", failure_reason: reason, send_claimed_at: null }).eq("id", message.id);
  if (failError) throw failError;
  await finish("failed", result.status === "unknown" ? "Outcome unknown" : reason.slice(0, 200), message.id as string);
  await stopEnrollment(db, enrollment.id, "stopped", result.status === "unknown" ? STOP_REASON.outcomeUnknown : "A step could not be sent");
  if (result.status === "failed" && result.mailbox) return { kind: "mailbox_failed", reason: result.reason };
  return { kind: "failed" };
}

/**
 * DISC-CAMP-P0-06.1: the enrollments of one campaign whose next step is a person's and is
 * due. Nothing is sent for them. Each is read through `resolveTaskStates`, the function
 * the Today list uses, and:
 *  - one whose follow-ups have stopped (a reply, a won or lost outcome, an opt-out, a
 *    deleted contact) is stopped with the reason;
 *  - one with nothing to do the step with (no phone number for a call), or no text, has
 *    the step recorded as passed over with the reason and moves to its next step;
 *  - the rest wait for the person.
 * It reads them all, a page at a time by id, so none is left unchecked behind the others.
 */
async function settleTasks(ctx: WorkspaceContext, detail: CampaignDetail, summary: TickSummary, outOfTime: () => boolean): Promise<void> {
  const { db, now } = ctx;
  const taskSteps = detail.steps.filter((step) => isTaskChannel(step.channel));
  if (taskSteps.length === 0) return;
  let after: string | null = null;
  for (;;) {
    if (outOfTime()) return;
    let query = db
      .from("outreach_enrollments")
      .select("*")
      .eq("campaign_id", detail.campaign.id)
      .eq("status", "active")
      .in("next_step_position", taskSteps.map((step) => step.position))
      .lte("next_due_at", now.toISOString());
    if (after) query = query.gt("id", after);
    const { data, error } = await query.order("id").limit(TASK_PAGE);
    if (error) throw error;
    const page = (data ?? []) as Enrollment[];
    if (page.length === 0) return;
    after = page[page.length - 1]!.id;

    const items: TaskItem[] = page.map((enrollment) => {
      const step = taskSteps.find((entry) => entry.position === enrollment.next_step_position)!;
      return { enrollment, step, templates: detail.templates.filter((template) => template.step_id === step.id) };
    });
    const states = await resolveTaskStates(
      { discovery: db, core: ctx.core, businessId: ctx.businessId },
      items,
      { fromName: ctx.mailbox.fromName, offeringName: ctx.offeringName, businessName: ctx.businessName },
    );
    for (const item of items) {
      const state = states.get(item.enrollment.id);
      if (!state || state.kind === "ready") {
        summary.tasksWaiting += 1;
      } else if (state.kind === "stop") {
        await stopEnrollment(db, item.enrollment.id, state.status, state.reason);
        summary.stopped += 1;
      } else {
        // Passed over, with the reason on the record. If the record cannot be written
        // the step is left as it is for the next tick.
        const row = await claim(db, item.enrollment.id, item.step.id, state.code);
        if (!row || row.status === "deferred") continue;
        await advance(db, item.enrollment, item.step, detail.steps, now);
        summary.skipped += 1;
      }
    }
    if (page.length < TASK_PAGE) return;
  }
}

/** The prospect's open email conversation, or a new one, marked as awaiting a reply. */
async function openConversation(db: SupabaseClient, enrollment: Enrollment, contactId: string | null, now: Date): Promise<string> {
  const { data: existing, error } = await db
    .from("conversations")
    .select("id")
    .eq("prospect_id", enrollment.prospect_id)
    .eq("channel", "email")
    .neq("status", "closed")
    .order("last_message_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (existing) {
    const { error: updateError } = await db.from("conversations").update({ status: "awaiting_reply", last_message_at: now.toISOString() }).eq("id", existing.id);
    if (updateError) throw updateError;
    return existing.id as string;
  }
  const { data: created, error: createError } = await db
    .from("conversations")
    .insert({ workspace_id: enrollment.workspace_id, prospect_id: enrollment.prospect_id, contact_id: contactId, channel: "email", status: "awaiting_reply", last_message_at: now.toISOString() })
    .select("id")
    .single();
  if (createError) throw createError;
  return created.id as string;
}

/** Pauses a campaign for a reason the page will show. Only an active one. */
async function pause(db: SupabaseClient, campaignId: string, reason: string): Promise<boolean> {
  const { data, error } = await db
    .from("outreach_campaigns")
    .update({ status: "paused", pause_reason: reason.slice(0, 300) })
    .eq("id", campaignId)
    .eq("status", "active")
    .select("id");
  if (error) throw error;
  return (data ?? []).length > 0;
}

/**
 * DISC-CAMP-P0-04.3: after 20 sent emails, a campaign whose bounces and complaints pass
 * 8% of them is paused, with the numbers in the reason. Returns whether it paused.
 */
export async function pauseIfBouncing(db: SupabaseClient, campaignId: string): Promise<boolean> {
  const { data, error } = await db.from("outreach_sends").select("status, bounced_at").eq("campaign_id", campaignId).eq("status", "sent");
  if (error) throw error;
  const sent = (data ?? []).length;
  const bounced = (data ?? []).filter((row) => row.bounced_at !== null && row.bounced_at !== undefined).length;
  if (sent < AUTO_PAUSE_MIN_SENDS || bounced / sent <= AUTO_PAUSE_RATE) return false;
  return pause(db, campaignId, `Paused automatically: ${bounced} of ${sent} emails bounced or were reported as unwanted (more than ${Math.round(AUTO_PAUSE_RATE * 100)}%).`);
}

export async function runCampaignTick(options: TickOptions = {}): Promise<TickSummary> {
  const now = options.now ?? new Date();
  const startedAt = Date.now();
  const budgetMs = options.budgetMs ?? TICK_BUDGET_MS;
  const db = createAdminClient();
  const summary: TickSummary = { campaigns: 0, sent: 0, failed: 0, skipped: 0, deferred: 0, repliesRead: 0, bouncesRead: 0, stopped: 0, completed: 0, enrolled: 0, tasksWaiting: 0, paused: [], outOfTime: false };
  const outOfTime = () => Date.now() - startedAt > budgetMs;
  const sendsLeft = () => (options.maxSends === undefined ? Infinity : options.maxSends - summary.sent);

  let query = db.from("outreach_campaigns").select("id, workspace_id").eq("status", "active").order("launched_at");
  if (options.campaignId) query = query.eq("id", options.campaignId);
  const { data: active, error } = await query;
  if (error) throw error;

  const byWorkspace = new Map<string, string[]>();
  for (const row of (active ?? []) as { id: string; workspace_id: string }[]) {
    byWorkspace.set(row.workspace_id, [...(byWorkspace.get(row.workspace_id) ?? []), row.id]);
  }

  workspaces: for (const [workspaceId, campaignIds] of byWorkspace) {
    if (outOfTime()) break;
    try {
      const businessId = await getBusinessIdForWorkspace(workspaceId, db);
      if (!businessId) continue;
      const core = createCoreAdminClient({ schema: "core" });

      // DISC-CAMP-P0-04.1: first read what arrived in the workspace's mailbox, whatever
      // the hour, so a prospect who replied or bounced is stopped before its next step.
      // If the mailbox is meant to be read and cannot be, nothing is sent for it now.
      const mailbox = await loadMailboxForSending(workspaceId, db);
      let inboxReadable = true;
      if (mailbox?.imap) {
        const inbox = await syncMailboxInbox(db, workspaceId, mailbox, options.imap, now);
        if (inbox.ok) {
          summary.repliesRead += inbox.replies;
          summary.bouncesRead += inbox.bounces;
        } else {
          inboxReadable = false;
        }
      }

      const details: CampaignDetail[] = [];
      /** Running campaigns with a step for a person, whatever the hour: nothing is sent for them. */
      const withTasks: CampaignDetail[] = [];
      for (const campaignId of campaignIds) {
        const detail = await getCampaignDetail(campaignId, db);
        if (!detail || detail.campaign.status !== "active") continue;
        summary.campaigns += 1;
        // DISC-CAMP-P0-07.2: prospects that became eligible since launch join a campaign
        // that asks for it, by the same rule and with the same counted reasons.
        if (detail.campaign.auto_enroll) {
          try {
            summary.enrolled += (await enrolAudience(detail, { discovery: db, core, businessId }, now)).enrolled;
          } catch (enrolError) {
            console.error("New prospects could not be added to a campaign:", enrolError instanceof Error ? enrolError.message : enrolError);
          }
        }
        // A bounce just read may have taken a campaign over the limit.
        if (await pauseIfBouncing(db, detail.campaign.id)) {
          summary.paused.push(detail.campaign.id);
          continue;
        }
        if (detail.steps.some((step) => isTaskChannel(step.channel))) withTasks.push(detail);
        if (inSendWindow(detail.campaign, now)) details.push(detail);
      }
      if (details.length === 0 && withTasks.length === 0) continue;

      const due = new Map<string, Enrollment[]>();
      for (const detail of details) {
        // DISC-CAMP-P0-06.1: only enrollments whose next step the tick can act on: an
        // email, or a position past the last step (which completes it). One waiting on a
        // call, WhatsApp or LinkedIn step keeps a past due date until a person marks it
        // done; left in this batch, 200 of them would sit ahead of every due email.
        const taskPositions = new Set(detail.steps.filter((step) => isTaskChannel(step.channel)).map((step) => step.position));
        const { data, error: dueError } = await db
          .from("outreach_enrollments")
          .select("*")
          .eq("campaign_id", detail.campaign.id)
          .eq("status", "active")
          .in("next_step_position", POSITIONS.filter((position) => !taskPositions.has(position)))
          .lte("next_due_at", now.toISOString())
          .order("next_due_at")
          .limit(DUE_BATCH);
        if (dueError) throw dueError;
        due.set(detail.campaign.id, (data ?? []) as Enrollment[]);
      }
      const dueCount = [...due.values()].reduce((total, list) => total + list.length, 0);
      if (dueCount === 0 && withTasks.length === 0) continue;

      // No verified mailbox: the claim would refuse every send, so none is attempted.
      // Replies that could not be read: nobody is written to until they can be.
      if (!mailbox || !inboxReadable) {
        summary.deferred += dueCount;
        continue;
      }
      const workspace = await getWorkspace(workspaceId, db);
      const product = workspace ? await getProduct(workspace.product_id, db) : null;
      const business = product ? await getBusiness(product.business_id, core) : null;
      if (!product || !business) {
        summary.deferred += dueCount;
        continue;
      }
      const ctx: WorkspaceContext = {
        db,
        core,
        businessId,
        brandName: product.name ?? business.name,
        offeringName: product.name,
        businessName: business.name,
        websiteUrl: product.website ?? business.website ?? null,
        mailbox,
        now,
        smtp: options.smtp,
        openingDeps: options.openingDeps,
      };

      // The first batch straight after Activate only sends: no step for a person is due yet.
      if (options.maxSends === undefined) {
        for (const detail of withTasks) await settleTasks(ctx, detail, summary, outOfTime);
      }

      for (const detail of details) {
        for (const enrollment of due.get(detail.campaign.id) ?? []) {
          if (outOfTime()) {
            summary.outOfTime = true;
            break workspaces;
          }
          if (sendsLeft() <= 0) break workspaces;
          const outcome = await processEnrollment(ctx, detail, enrollment);
          if (outcome.kind === "mailbox_failed") {
            summary.failed += 1;
            // The mailbox itself failed: every other send would too. Pause, and say why.
            const { error: mailboxError } = await db.from("sender_mailboxes").update({ status: "failed", last_error: outcome.reason.slice(0, 500) }).eq("id", mailbox.id);
            if (mailboxError) throw mailboxError;
            // DISC-CAMP-P0-02.5: it is the business's mailbox, so this stops every offering's.
            const { data: running, error: runningError } = await db
              .from("outreach_campaigns")
              .select("id")
              .in("workspace_id", await listWorkspaceIdsForBusiness(businessId, db))
              .eq("status", "active");
            if (runningError) throw runningError;
            for (const { id: campaignId } of (running ?? []) as { id: string }[]) {
              if (await pause(db, campaignId, `Paused automatically: the mailbox couldn't send. ${outcome.reason}`)) summary.paused.push(campaignId);
            }
            continue workspaces;
          }
          if (outcome.kind === "deferred") {
            summary.deferred += 1;
            if (outcome.stop === "workspace") continue workspaces;
            if (outcome.stop === "campaign") break;
            continue;
          }
          if (outcome.kind === "waiting") continue;
          summary[outcome.kind] += 1;
        }
        if (await pauseIfBouncing(db, detail.campaign.id)) summary.paused.push(detail.campaign.id);
      }
    } catch (workspaceError) {
      // One workspace's failure must not stop the others. Nothing was sent past the error.
      console.error("A campaign tick failed for a workspace:", workspaceError instanceof Error ? workspaceError.message : workspaceError);
    }
  }
  if (outOfTime()) summary.outOfTime = true;
  return summary;
}
