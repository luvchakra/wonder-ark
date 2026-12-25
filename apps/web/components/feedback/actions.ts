"use server";

import { submitFeedback, type SubmitFeedbackInput, type SubmitFeedbackResult } from "@cofounderai/core/feedback/submit";

export async function submitFeedbackAction(input: SubmitFeedbackInput): Promise<SubmitFeedbackResult> {
  return submitFeedback(input);
}
