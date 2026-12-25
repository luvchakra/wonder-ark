"use server";

import { revalidatePath } from "next/cache";
import { setFeedbackEnabled } from "@cofounderai/core/admin/platform-feedback";

export async function setFeedbackEnabledAction(enabled: boolean, reason: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const result = await setFeedbackEnabled({ enabled, reason });
  if (result.ok) revalidatePath("/platform/feedback");
  return result;
}
