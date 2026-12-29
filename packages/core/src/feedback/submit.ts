import { z } from "zod";
import { createClient } from "../db/server";

/**
 * PLATFORM-P1-19.1: feedback about the app from a signed-in user. The database decides who may
 * send (platform.submit_feedback: signed in, switched on, own business, ten an hour); this
 * validates the text and turns its refusals into something a person can read.
 * PLATFORM-P1-19.2: each message is either feedback or a complaint, as its sender chose.
 */
export const FEEDBACK_KINDS = ["feedback", "complaint"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
export const FEEDBACK_MAX_LENGTH = 2000;

const feedbackSchema = z.object({
  kind: z.enum(FEEDBACK_KINDS, "Choose feedback or complaint."),
  message: z.string().trim().min(1, "Write your message first.").max(FEEDBACK_MAX_LENGTH, `Keep it to ${FEEDBACK_MAX_LENGTH} characters.`),
  page: z
    .string()
    .transform((v) => v.split(/[?#]/)[0]!.slice(0, 300))
    .refine((v) => v.startsWith("/"), "Unknown page."),
  businessId: z.string().uuid().nullable(),
});
export type SubmitFeedbackInput = z.input<typeof feedbackSchema>;
export type SubmitFeedbackResult = { ok: true } | { ok: false; error: string };

export async function submitFeedback(input: SubmitFeedbackInput): Promise<SubmitFeedbackResult> {
  const parsed = feedbackSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const platform = await createClient({ schema: "platform" });
  const { error } = await platform.rpc("submit_feedback", {
    p_message: parsed.data.message,
    p_page: parsed.data.page,
    p_business_id: parsed.data.businessId,
    p_kind: parsed.data.kind,
  });
  if (!error) return { ok: true };
  if (error.code === "FB001") return { ok: false, error: "Feedback and complaints are turned off right now." };
  if (error.code === "FB002") return { ok: false, error: "You've sent a lot of messages this hour. Try again later." };
  console.error("Feedback not saved:", error.code);
  return { ok: false, error: "Your message wasn't sent. Try again." };
}

/** Whether to show the Feedback button. Hidden when the switch can't be read: a button that
 * can't send is worse than none, and it never takes the page down. */
export async function isFeedbackEnabled(): Promise<boolean> {
  try {
    const platform = await createClient({ schema: "platform" });
    const { data, error } = await platform.from("feedback_settings").select("enabled").maybeSingle();
    if (error) throw error;
    return data?.enabled === true;
  } catch (e) {
    console.error("Feedback switch unavailable:", (e as { code?: string }).code ?? "unknown error");
    return false;
  }
}
