"use server";

import { revalidatePath, updateTag } from "next/cache";
import { PUBLIC_SIGN_IN_CACHE_TAG } from "@cofounderai/core/auth/public-sign-in";
import { setPublicSignIn } from "@cofounderai/core/admin/platform-public-sign-in";
import { removeFromWaitlist } from "@cofounderai/core/admin/platform-waitlist";

type Result = { ok: true } | { ok: false; error: string };

/** PLATFORM-P1-21.1 -- open sign-up and sign-in, or show "Coming soon". The public pages are
 * saved copies, so they are refreshed at once. */
export async function setPublicSignInAction(open: boolean, reason: string): Promise<Result> {
  const result = await setPublicSignIn({ open, reason });
  if (!result.ok) return result;
  updateTag(PUBLIC_SIGN_IN_CACHE_TAG);
  revalidatePath("/", "layout");
  return result;
}

/** PLATFORM-P1-21.2 -- take someone off the waitlist, for when they ask. */
export async function removeFromWaitlistAction(id: string): Promise<Result> {
  const result = await removeFromWaitlist(id);
  if (result.ok) revalidatePath("/platform/sign-in");
  return result;
}
