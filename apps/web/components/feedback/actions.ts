"use server";

import { after } from "next/server";
import { handOverFeedbackQuietly } from "@cofounderai/core/feedback/tickets";
import { submitFeedback, type SubmitFeedbackInput, type SubmitFeedbackResult } from "@cofounderai/core/feedback/submit";

export async function submitFeedbackAction(input: SubmitFeedbackInput): Promise<SubmitFeedbackResult> {
  const result = await submitFeedback(input);
  // PLATFORM-P1-19.3: the ticket is made after the sender is thanked, and never changes the answer.
  if (result.ok) after(handOverFeedbackQuietly);
  return result;
}
