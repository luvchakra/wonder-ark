import { UNTRUSTED_RULES, untrusted } from "../shared/untrusted";
import type { StepChannel, StepPurpose, TaskChannel } from "../../lib/campaigns/types";

export const WRITE_CAMPAIGN_MESSAGES_PROMPT_VERSION = "write_campaign_messages_v4";

/** The merge fields the model may use. `first_name` is left out on purpose: many
 * prospects are written to at a shared mailbox, and a message that needs a first name
 * would have to be skipped for them. A person can add it when editing. */
export const CAMPAIGN_PROMPT_FIELDS = ["company", "city", "line_of_work", "offering", "sender_name", "business_name"] as const;

const PURPOSE_BRIEF: Record<StepPurpose, string> = {
  intro: "The first email, 50 to 90 words: open with a situation this kind of business would recognise from its working day, say in one or two sentences what the offering does about it, and end with one easy question.",
  follow_up: "A short follow-up, 35 to 70 words: one new, specific thing the offering does that this kind of business would use, and one easy question. Do not repeat the first email or apologise for writing.",
  last_note: "The last note, 25 to 50 words: says in a friendly way that this is the final email, and that they can reply whenever it is useful.",
  call: "Not an email.",
};

/** DISC-CAMP-P0-06.1: a step a person does. The draft is for them to say or send. */
const TASK_BRIEF: Record<TaskChannel, string> = {
  call: "Not an email. Talking points for a phone call that a person at the business makes: how to open, the one problem to raise, two or three questions to ask, and how to close with a next step. 60 to 140 words, as short lines.",
  whatsapp: "Not an email. A short WhatsApp message that a person at the business sends themselves: who they are, one reason it is relevant, and one question. 25 to 60 words.",
  linkedin: "Not an email. A short LinkedIn message that a person at the business sends themselves: who they are, one reason it is relevant, and one question. 25 to 60 words.",
};

/**
 * DISC-CAMP-P0-03.1: one request writes every email step of a campaign for one line of
 * work, so a sequence reads as one thread and a campaign costs one call per line of
 * work rather than one per step.
 *
 * Everything that is not the platform's own instruction is fenced as quoted material:
 * the offering's profile (it began as a crawled website), the ideal customer's notes,
 * and the line of work itself, which is a prospect record's `industry` and may have
 * been written by a source or an import.
 */
export function writeCampaignMessagesPrompt(input: {
  offeringName: string;
  businessName: string;
  productProfile: unknown;
  idealCustomer: { painPoints: string[]; buyingSignals: string[] } | null;
  /** The line of work these messages are for, or null for the general text. */
  lineOfWork: string | null;
  /** `channel` is left out for an email. A sequence of emails only reads as it always has. */
  steps: { position: number; purpose: StepPurpose; delayDays: number; channel?: StepChannel }[];
  /** DISC-CAMP-P0-03.4: one message is being written again. Its present text and the rest
   * of the sequence may have been edited by anyone in the business, so they are quoted. */
  again?: { current: { subject: string | null; body: string }; others: { position: number; subject: string | null; body: string }[] };
}): string {
  const fields = CAMPAIGN_PROMPT_FIELDS.map((field) => `{{${field}}}`).join(", ");
  const taskOf = (step: { channel?: StepChannel }): TaskChannel | null => (step.channel && step.channel !== "email" ? step.channel : null);
  const hasTasks = input.steps.some((step) => taskOf(step));
  const steps = input.steps
    .map((step) => {
      const task = taskOf(step);
      const when = step.position === 1 ? "" : ` (${task ? "done" : "sent"} ${step.delayDays} days after the one before)`;
      return `- Step ${step.position}${when}: ${task ? TASK_BRIEF[task] : PURPOSE_BRIEF[step.purpose]}`;
    })
    .join("\n");
  // DISC-CAMP-P0-06.1: said only when the sequence has a step that is not an email.
  const taskRules = hasTasks
    ? `
Rules for a step that is not an email (a call, a WhatsApp message or a LinkedIn message):
- A person at the business does it. Write what they would say or send, in the first person. Nothing is sent for them.
- Leave its subject empty. It has no signature lines.
- The same placeholders and no others. No link, web address, phone number or email address, and no invented facts.
`
    : "";

  return `You write short business-to-business outreach emails for a small business. Write one email for each step listed below. They are a sequence sent to the same company, so later ones follow from the first.

${UNTRUSTED_RULES}

Rules for every email:
- Write the way a thoughtful person writes to a busy stranger: everyday words, short sentences (under 20 words where you can), one idea per email. No hype, no pressure, no invented facts.
- Name one concrete thing from their work (a missed service visit, a quote nobody followed up) instead of abstract nouns. Do not list the offering's features; pick the one or two that matter here.
- Avoid brochure words: streamline, seamless, leverage, solution, unify, robust, empower, optimise, operational challenge, single source of truth, shared data model, disconnected systems. Avoid stock openings such as "I am reaching out", "I am writing to" and "Following up on my previous note".
- Describe a problem as something that can happen, never as a fact about the recipient. Promise no result: not "eliminates", "ensures", "never miss" or "guarantees".
- Start with the first sentence and stop after the closing question or line: the greeting and "Best regards" are added for you.
- Two to four short paragraphs with a blank line between them, one idea each. The closing question is its own paragraph.
- Formatting, only where it makes the email quicker to read: when two or three short points belong together, write them as a list, one per line, each starting with "- " and under 12 words, after a line that introduces them. Put **two asterisks** around at most two short phrases (2 to 5 words) the reader should not miss. An email may have neither, and the last note has neither. No other markup, and none in the subject.
- Mention only what the offering profile below supports. Never invent customers, numbers, prices, awards or features.
- The recipient is a stranger. Never say or suggest that you already work with them, or with other companies like them ("we work with {{company}} and other teams"). Say what the offering does instead.
- Use {{company}} at most once per email, and {{city}} only where a person would really mention it.
- Use these placeholders exactly as written where the detail belongs, and no others: ${fields}. They are filled in later for each recipient. Never write a placeholder in square brackets or any other form, and never write a recipient's name.
- {{line_of_work}} is filled with a plain trade in lower case, such as "solar installation and maintenance". Use it only where that reads naturally ("companies in {{line_of_work}}"), at most once per email and never in the subject.
- Do not include any link, web address, phone number or attachment. The email's footer adds the sender's details and the unsubscribe link.
- A truthful subject line of at most 7 words, in sentence case like a note to a colleague, that says what the email is about. The company's name is not needed in it. No "Re:" or "Fwd:".
- End with ${"{{sender_name}}"} on its own line, then ${"{{business_name}}"}.
${taskRules}
Steps to write:
${steps}

The offering is "${input.offeringName.replace(/"/g, "'").slice(0, 120)}", sold by "${input.businessName.replace(/"/g, "'").slice(0, 120)}".

${untrusted("offering profile", JSON.stringify(input.productProfile ?? {}, null, 2), 6000)}

${untrusted(
  "ideal customer notes",
  input.idealCustomer
    ? `Pain points: ${input.idealCustomer.painPoints.join("; ")}\nBuying signals: ${input.idealCustomer.buyingSignals.join("; ")}`
    : "",
  2000,
)}

${
  input.lineOfWork
    ? `These emails go to companies in one line of work, named in the block below. Write for that line of work specifically: the problem as such a business meets it, in its own everyday words.\n\n${untrusted("line of work", input.lineOfWork, 200)}`
    : "These emails go to companies whose line of work is not known or varies. Do not assume a line of work and do not use {{line_of_work}}."
}
${
  input.again
    ? `\nThis step is being written again. Its present text is below: take a clearly different approach, with a different opening and example, and do not reuse its sentences. The other steps stay as they are, so do not repeat what they say.\n\n${untrusted("present text", `${input.again.current.subject ?? ""}\n\n${input.again.current.body}`, 3000)}\n\n${untrusted(
        "other steps",
        input.again.others.map((other) => `Step ${other.position}: ${other.subject ?? ""}\n${other.body}`).join("\n\n"),
        5000,
      )}\n`
    : ""
}
Return one entry per step, with its step number, subject and body.`;
}
