import { tidyFormatting } from "@cofounderai/core/email/blocks";
import { generateObject } from "ai";
import { z } from "zod";
import { createClient } from "../../db/server";
import {
  WRITE_CAMPAIGN_MESSAGES_PROMPT_VERSION,
  writeCampaignMessagesPrompt,
} from "../../prompts/outreach/write_campaign_messages_v4";
import { hashInput } from "../ai/hash";
import { resolveAiModel, toAiProviderError } from "../ai/router";
import { recordAiRun } from "../ai/usage";
import { getIcpProfile } from "../icp/queries";
import { getBusiness, getProduct, getWorkspace } from "../tenancy/queries";
import { assertWithinUsageLimit } from "../usage/limits";
import { authoriseCampaigns, getCampaignDetail, previewAudience } from "./campaigns";
import { fieldsUsed, templateProblem } from "./render";
import { GENERAL_SEGMENT, isTaskChannel, type CampaignStep, type CampaignTemplate, type StepChannel } from "./types";

/**
 * DISC-CAMP-P0-03.1 / 06.1: "Write messages". For a draft campaign, writes the text of
 * every step, once for each line of work in the audience (the twelve most common) and
 * once for everyone else. An email step gets an email. A call step gets talking points
 * and a WhatsApp or LinkedIn step a short message: drafts for a person, which WonderArk
 * never sends.
 *
 * What this code decides, whatever the model returns:
 *  - it runs only on a person's click, for a licensed member with discovery.manage, and
 *    passes the workspace's usage check before each request;
 *  - one request per line of work writes all the steps, and a request whose input has
 *    been answered before (same prompt, version and model) is not sent again: the
 *    earlier answer is copied from the template it was stored in;
 *  - the answer is a draft. It is stored as a template labelled AI-generated, which the
 *    person can read and edit before Activate; nothing is sent by writing it;
 *  - an answer is stored only if it has exactly the steps asked for, uses only the
 *    listed merge fields, stays inside the length limits and contains no link, address
 *    or phone number. Anything else is refused whole for that line of work and reported;
 *  - text a person has written or edited is never overwritten, except an edited message
 *    the person asks to have written again (`rewriteCampaignMessage`).
 */

const OPERATION = "write_campaign_messages";
/** Lines of work written at the same time. */
const LINES_AT_ONCE = 3;

const MessagesSchema = z.object({
  messages: z
    .array(
      z.object({
        step: z.number().int().describe("The step number this email is for"),
        subject: z.string().describe("Subject line, at most 9 words. Empty for a step that is not an email"),
        body: z.string().describe("The step's text, using only the allowed placeholders"),
      }),
    )
    .describe("One entry per step asked for"),
});

const LINK = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|in|org|net|io|co|app|ai|biz|info)\b)/i;
const PHONE = /(\+?\d[\d\s().-]{8,}\d)/;
const ADDRESS = /[^\s@]+@[^\s@]+\.[^\s@]+/;

/** "We work with {{company}} and other teams", "our customers in Pune": a relationship nobody
 * told us about. Seen in a live draft on 2026-12-24 (DISC-LAUNCH-P0-01.1). */
const CLAIMED_CUSTOMERS =
  /\b(?:we|i)(?:['’]ve| have)? (?:already |currently |also |often |regularly )?(?:work|worked|working|partner|partnered) (?:closely )?with\b|\bour (?:other |existing |current )?(?:clients|customers)\b/i;

/** Why a written message cannot be stored, or null. Pure. A call, WhatsApp or LinkedIn
 * draft (DISC-CAMP-P0-06.1) has no subject: only its text is checked, by the same rules. */
export function writtenMessageProblem(subject: string, body: string, generalOnly: boolean, channel: StepChannel = "email"): string | null {
  const task = isTaskChannel(channel);
  if (task) subject = "";
  else if (subject.trim().length < 3 || subject.length > 150) return "subject length";
  if (body.trim().length < (task ? 20 : 40) || body.length > (channel === "email" ? 1800 : channel === "call" ? 1500 : 700)) return "body length";
  if (templateProblem(subject, body)) return "placeholder outside the list";
  const used = fieldsUsed(`${subject}\n${body}`).fields;
  if (used.includes("first_name")) return "uses a first name";
  if (generalOnly && used.includes("line_of_work")) return "names a line of work in the general text";
  const text = `${subject}\n${body}`;
  if (LINK.test(text)) return "contains a link";
  if (ADDRESS.test(text)) return "contains an email address";
  if (PHONE.test(text)) return "contains a phone number";
  if (/\[[^\]]{1,40}\]/.test(text)) return "bracket placeholder";
  if (CLAIMED_CUSTOMERS.test(text)) return "claims customers we can't confirm";
  return null;
}

export type WriteMessagesOutcome =
  | {
      status: "completed";
      /** Lines of work whose text was written or copied, the general one included. */
      written: string[];
      /** Lines of work whose text already existed and was left alone. */
      kept: string[];
      /** Lines of work the model's answer was refused for, with why. */
      failed: { segment: string; reason: string }[];
      modelCalls: number;
    }
  | { status: "refused"; message: string };

type WrittenMessage = { step: number; subject: string; body: string };
type Prompt = Parameters<typeof writeCampaignMessagesPrompt>[0];

const NOT_EDITABLE = (status: string) => (status === "active" ? "Pause the campaign to write or change its messages." : "A finished campaign can't be changed.");

/** What every message of a campaign is written from, or null when the offering has no profile yet. */
async function writingFrom(workspaceId: string): Promise<Pick<Prompt, "offeringName" | "businessName" | "productProfile" | "idealCustomer"> | null> {
  const workspace = await getWorkspace(workspaceId);
  const product = workspace ? await getProduct(workspace.product_id) : null;
  const business = product ? await getBusiness(product.business_id) : null;
  if (!product?.product_profile || !business) return null;
  const icp = await getIcpProfile(workspaceId);
  return {
    offeringName: product.name,
    businessName: business.name,
    productProfile: product.product_profile,
    idealCustomer: icp?.status === "approved" ? { painPoints: icp.pain_points ?? [], buyingSignals: icp.buying_signals ?? [] } : null,
  };
}
const NO_PROFILE = "Generate the offering's profile on Overview first: the messages are written from it.";

const promptStep = (step: CampaignStep): Prompt["steps"][number] => ({
  position: step.position,
  purpose: step.purpose,
  delayDays: step.delay_days,
  ...(isTaskChannel(step.channel) ? { channel: step.channel } : {}),
});

/** One request to the model, within the usage limit and recorded whatever comes of it. */
async function askModel(
  workspaceId: string,
  prompt: string,
  { accountId, provider, modelId, model }: Awaited<ReturnType<typeof resolveAiModel>>,
  inputHash: string,
): Promise<{ ok: true; messages: WrittenMessage[]; aiRunId: string | null } | { ok: false; reason: string }> {
  await assertWithinUsageLimit(workspaceId);
  const startedAt = Date.now();
  const run = { workspaceId, operation: OPERATION, model: modelId, promptVersion: WRITE_CAMPAIGN_MESSAGES_PROMPT_VERSION, inputHash, accountId, provider };
  try {
    const response = await generateObject({ model, schema: MessagesSchema, prompt });
    const aiRunId = await recordAiRun({
      ...run,
      inputTokens: response.usage.inputTokens,
      outputTokens: response.usage.outputTokens,
      status: "succeeded",
      durationMs: Date.now() - startedAt,
    });
    return { ok: true, messages: response.object.messages, aiRunId };
  } catch (error) {
    const aiError = toAiProviderError(error, provider);
    await recordAiRun({ ...run, status: "failed", durationMs: Date.now() - startedAt, errorCode: aiError.code });
    return { ok: false, reason: aiError.message };
  }
}

export type RewriteOutcome = { status: "written" } | { status: "refused"; message: string };

/**
 * DISC-CAMP-P0-03.4: "Write again" on one drafted message. Only that message changes, and
 * only once its new text has passed every check; if anything fails, the old text stays.
 * The model sees the old text and the rest of the sequence, as quoted material, so the new
 * one differs and still follows on. An edited message can be written again too: the page
 * says that replaces the edit.
 */
export async function rewriteCampaignMessage(templateId: string): Promise<RewriteOutcome> {
  const supabase = await createClient();
  const { data: found, error } = await supabase.from("outreach_templates").select("*").eq("id", templateId).maybeSingle();
  if (error) throw error;
  if (!found) throw new Error("Message not found.");
  const template = found as CampaignTemplate & { updated_at: string };
  await authoriseCampaigns(template.workspace_id);
  const detail = await getCampaignDetail(template.campaign_id);
  const step = detail?.steps.find((entry) => entry.id === template.step_id);
  if (!detail || !step) throw new Error("Message not found.");
  if (detail.campaign.status !== "draft" && detail.campaign.status !== "paused") return { status: "refused", message: NOT_EDITABLE(detail.campaign.status) };
  if (template.origin === "user_provided") return { status: "refused", message: "You wrote this message yourself, so it isn't written again." };
  const from = await writingFrom(template.workspace_id);
  if (!from) return { status: "refused", message: NO_PROFILE };

  const generalOnly = template.segment === GENERAL_SEGMENT;
  const others = detail.templates
    .filter((entry) => entry.segment === template.segment && entry.id !== template.id)
    .map((entry) => ({ position: detail.steps.find((other) => other.id === entry.step_id)?.position ?? 0, subject: entry.subject, body: entry.body }))
    .sort((a, b) => a.position - b.position);
  const prompt = writeCampaignMessagesPrompt({
    ...from,
    lineOfWork: generalOnly ? null : template.segment,
    steps: [promptStep(step)],
    again: { current: { subject: template.subject, body: template.body }, others },
  });
  const ai = await resolveAiModel(template.workspace_id, OPERATION);
  const answer = await askModel(template.workspace_id, prompt, ai, hashInput({ prompt, version: WRITE_CAMPAIGN_MESSAGES_PROMPT_VERSION, model: ai.modelId }));
  if (!answer.ok) return { status: "refused", message: answer.reason };
  const problem = checkAnswer(answer.messages, [step], generalOnly);
  if (problem) return { status: "refused", message: `The text that came back couldn't be used (${problem}). Your message is unchanged; try again.` };

  const message = answer.messages.find((entry) => entry.step === step.position)!;
  // Only the text that was read is replaced: an edit saved while the model wrote is kept.
  const { data: saved, error: saveError } = await supabase
    .from("outreach_templates")
    .update({ ...textOf(step, message), origin: "ai_generated", ai_run_id: answer.aiRunId })
    .eq("id", template.id)
    .eq("updated_at", template.updated_at)
    .select("id");
  if (saveError) throw saveError;
  return (saved ?? []).length === 1 ? { status: "written" } : { status: "refused", message: "This message was changed while the new one was being written, so it was left as it is." };
}

/** A written message as it is stored. A step for a person has no subject line. */
const textOf = (step: CampaignStep, message: WrittenMessage) => ({
  subject: isTaskChannel(step.channel) ? null : message.subject.replaceAll("**", "").replace(/\s+/g, " ").trim(),
  body: (isTaskChannel(step.channel) ? message.body.replaceAll("**", "") : tidyFormatting(message.body)).trim(),
});

export async function writeCampaignMessages(campaignId: string): Promise<WriteMessagesOutcome> {
  const detail = await getCampaignDetail(campaignId);
  if (!detail) throw new Error("Campaign not found.");
  const { campaign, steps, templates } = detail;
  await authoriseCampaigns(campaign.workspace_id);
  // DISC-CAMP-P0-05.4: also while paused, for a follow-up that was added then.
  if (campaign.status !== "draft" && campaign.status !== "paused") {
    return { status: "refused", message: NOT_EDITABLE(campaign.status) };
  }

  // DISC-CAMP-P0-06.1: every step has text, a step for a person included.
  const sequence = [...steps].sort((a, b) => a.position - b.position);
  if (sequence.length === 0) return { status: "refused", message: "This campaign has no step to write." };

  const from = await writingFrom(campaign.workspace_id);
  if (!from) return { status: "refused", message: NO_PROFILE };

  // A draft is written for the lines of work it would enrol. A paused campaign already
  // has its people: a step added to it is written for the lines of work it has text for.
  const lines =
    campaign.status === "draft"
      ? (await previewAudience(campaign)).segments.map((entry) => entry.segment)
      : [...new Set(templates.map((template) => template.segment))].filter((segment) => segment !== GENERAL_SEGMENT).sort();
  const segments = [GENERAL_SEGMENT, ...lines];

  const supabase = await createClient();
  const written: string[] = [];
  const kept: string[] = [];
  const failed: { segment: string; reason: string }[] = [];
  let modelCalls = 0;

  const writeSegment = async (segment: string): Promise<void> => {
    const missing = sequence.filter((step) => !templates.some((template) => template.step_id === step.id && template.segment === segment));
    if (missing.length === 0) {
      kept.push(segment);
      return;
    }

    const prompt = writeCampaignMessagesPrompt({ ...from, lineOfWork: segment === GENERAL_SEGMENT ? null : segment, steps: sequence.map(promptStep) });
    const ai = await resolveAiModel(campaign.workspace_id, OPERATION);
    const inputHash = hashInput({ prompt, version: WRITE_CAMPAIGN_MESSAGES_PROMPT_VERSION, model: ai.modelId });

    // Asked before? Then the answer is already stored, in the templates that run produced.
    let messages: WrittenMessage[] | null = null;
    let aiRunId: string | null = null;
    const { data: prior, error: priorError } = await supabase
      .from("ai_runs")
      .select("id")
      .eq("workspace_id", campaign.workspace_id)
      .eq("operation", OPERATION)
      .eq("prompt_version", WRITE_CAMPAIGN_MESSAGES_PROMPT_VERSION)
      .eq("input_hash", inputHash)
      .eq("status", "succeeded")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (priorError) throw priorError;
    if (prior) {
      const { data: cached, error: cachedError } = await supabase
        .from("outreach_templates")
        .select("step_id, subject, body, origin")
        .eq("workspace_id", campaign.workspace_id)
        .eq("ai_run_id", prior.id)
        .eq("origin", "ai_generated");
      if (cachedError) throw cachedError;
      // The earlier answer is usable only if it is still whole: one unedited text per step.
      const { data: cachedSteps, error: stepsError } = (cached ?? []).length
        ? await supabase.from("outreach_campaign_steps").select("id, position").in("id", (cached ?? []).map((row) => row.step_id))
        : { data: [], error: null };
      if (stepsError) throw stepsError;
      const positionOf = new Map(((cachedSteps ?? []) as { id: string; position: number }[]).map((step) => [step.id, step.position]));
      const copied = sequence.map((step) => {
        const hit = (cached ?? []).find((row) => positionOf.get(row.step_id) === step.position);
        return hit && (hit.subject || isTaskChannel(step.channel)) ? { step: step.position, subject: (hit.subject as string | null) ?? "", body: hit.body as string } : null;
      });
      if (copied.every((entry) => entry !== null)) {
        messages = copied as { step: number; subject: string; body: string }[];
        aiRunId = prior.id as string;
      }
    }

    if (!messages) {
      modelCalls += 1;
      const answer = await askModel(campaign.workspace_id, prompt, ai, inputHash);
      // The provider is down or refused: say so, and keep what was already written.
      if (!answer.ok) {
        failed.push({ segment, reason: answer.reason });
        return;
      }
      ({ messages, aiRunId } = answer);
    }

    const problem = checkAnswer(messages, sequence, segment === GENERAL_SEGMENT);
    if (problem) {
      failed.push({ segment, reason: `The text that came back couldn't be used (${problem}). Nothing was stored for it.` });
      return;
    }

    const rows = missing.map((step) => {
      const message = messages!.find((entry) => entry.step === step.position)!;
      return {
        campaign_id: campaign.id,
        step_id: step.id,
        workspace_id: campaign.workspace_id,
        segment,
        ...textOf(step, message),
        origin: "ai_generated",
        ai_run_id: aiRunId,
      };
    });
    // A text a person saved meanwhile wins: the unique key refuses the row and it is left.
    const { error: insertError } = await supabase.from("outreach_templates").upsert(rows, { onConflict: "step_id,segment", ignoreDuplicates: true });
    if (insertError) throw insertError;
    written.push(segment);
  };

  // The general text first, since every campaign needs it. Then a few lines of work at a
  // time, so a long list finishes within one request.
  await writeSegment(GENERAL_SEGMENT);
  const queue = [...lines];
  await Promise.all(
    Array.from({ length: LINES_AT_ONCE }, async () => {
      for (let segment = queue.shift(); segment !== undefined; segment = queue.shift()) await writeSegment(segment);
    }),
  );
  const inOrder = (a: string, b: string) => segments.indexOf(a) - segments.indexOf(b);
  written.sort(inOrder);
  kept.sort(inOrder);
  failed.sort((a, b) => inOrder(a.segment, b.segment));

  return { status: "completed", written, kept, failed, modelCalls };
}

/** The answer must cover exactly the steps asked for, each passing every check. */
function checkAnswer(messages: { step: number; subject: string; body: string }[], steps: CampaignStep[], generalOnly: boolean): string | null {
  if (!Array.isArray(messages)) return "not a list of messages";
  for (const step of steps) {
    const matches = messages.filter((entry) => entry?.step === step.position);
    if (matches.length !== 1) return `step ${step.position} missing or repeated`;
    const { subject, body } = matches[0]!;
    if (typeof body !== "string" || (typeof subject !== "string" && !isTaskChannel(step.channel))) return `step ${step.position} has no text`;
    const problem = writtenMessageProblem(typeof subject === "string" ? subject : "", body, generalOnly, step.channel);
    if (problem) return `step ${step.position}: ${problem}`;
  }
  return null;
}
