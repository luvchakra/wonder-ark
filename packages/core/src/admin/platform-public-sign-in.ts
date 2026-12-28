import { z } from "zod";
import { requireSuperadmin } from "../rbac/platform-admin";
import { PUBLIC_SIGN_IN_KEY } from "../auth/public-sign-in";
import { createFeatureFlag, listFeatureFlags, updateFeatureFlag } from "./platform-feature-flags";

/** PLATFORM-P1-21.1: opens or closes sign-up and sign-in for everyone but platform admins,
 * through the audited feature-flag functions (auth/public-sign-in.ts). */
export const setPublicSignInSchema = z.object({
  open: z.boolean(),
  reason: z.string().trim().min(1, "A reason is required.").max(500, "Reason must be 500 characters or fewer."),
});
export type SetPublicSignInInput = z.input<typeof setPublicSignInSchema>;

export async function setPublicSignIn(input: SetPublicSignInInput): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireSuperadmin();
  const parsed = setPublicSignInSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input." };
  // The window is cleared too: a change here takes effect now and stays until the next one.
  const change = {
    description: "Sign-up and sign-in for everyone. Off shows Coming soon.",
    enabled: parsed.data.open,
    effectiveFrom: "",
    effectiveTo: "",
    reason: parsed.data.reason,
  };

  const existing = (await listFeatureFlags()).find((flag) => flag.featureKey === PUBLIC_SIGN_IN_KEY);
  if (existing) {
    const updated = await updateFeatureFlag({ id: existing.id, ...change });
    return updated.ok ? { ok: true } : { ok: false, error: updated.error };
  }
  const created = await createFeatureFlag({
    ...change,
    featureKey: PUBLIC_SIGN_IN_KEY,
    scopeType: "global",
    scopePlanId: "",
    scopeModuleKey: "",
    scopeCountryCode: "",
  });
  return created.ok ? { ok: true } : { ok: false, error: Object.values(created.fieldErrors)[0] ?? "Couldn't save the switch." };
}
