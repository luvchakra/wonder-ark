"use server";

import { z } from "zod";
import { createAdminClient } from "@cofounderai/core/db/admin";
import { publicFormRateLimited } from "../../lib/careers-rate-limit";

export type WaitlistState = { joined: true } | { joined: false; error: string; email: string } | null;

const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

/** PLATFORM-P1-21.2: anyone can call this, so the answer never says whether the address was
 * already on the list, and one visitor gets ten tries an hour. */
export async function joinWaitlist(_prev: WaitlistState, formData: FormData): Promise<WaitlistState> {
  const typed = String(formData.get("email") ?? "").slice(0, 300);
  const email = emailSchema.safeParse(typed);
  if (!email.success) return { joined: false, error: "Enter a valid email address.", email: typed };
  if (await publicFormRateLimited("waitlist", 10)) return { joined: false, error: "Too many tries. Try again in an hour.", email: typed };
  try {
    const { data, error } = await createAdminClient({ schema: "platform" }).rpc("join_waitlist", { p_email: email.data });
    if (!error && data === true) return { joined: true };
    console.error("[waitlist] not saved", error?.code ?? "hourly limit reached");
  } catch {
    console.error("[waitlist] not saved");
  }
  return { joined: false, error: "You couldn't be added just now. Try again later.", email: typed };
}
