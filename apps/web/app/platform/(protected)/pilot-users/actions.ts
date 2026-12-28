"use server";

import { revalidatePath } from "next/cache";
import { createPilotInvite, revokePilotInvite, type CreatePilotInviteInput } from "@cofounderai/core/admin/platform-pilots";

/** PLATFORM-P1-21.3 -- make a pilot invite link, or switch one off. */
export async function createPilotInviteAction(input: CreatePilotInviteInput): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const result = await createPilotInvite(input);
  if (result.ok) revalidatePath("/platform/pilot-users");
  return result;
}

export async function revokePilotInviteAction(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const result = await revokePilotInvite(id);
  if (result.ok) revalidatePath("/platform/pilot-users");
  return result;
}
