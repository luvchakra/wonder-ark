import { z } from "zod";
import { requireSuperadmin } from "../rbac/platform-admin";
import { LAUNCH_FEATURE_KEYS, getLaunchFeature } from "../lib/launch-features";
import { createFeatureFlag, listFeatureFlags, updateFeatureFlag } from "./platform-feature-flags";
import { setFeatureFlagRollout } from "./platform-feature-rollout";

/**
 * PLATFORM-P1-16.1: the one control a superadmin needs for a launch feature -- off, on for
 * named businesses, or on for everyone. It drives the ordinary feature flag of the same key
 * through its audited functions, creating the flag the first time, so history, rollback and
 * the staged rollout keep working on it.
 */
export const setLaunchFeatureSchema = z
  .object({
    key: z.string().refine((key) => (LAUNCH_FEATURE_KEYS as readonly string[]).includes(key), "Unknown feature."),
    audience: z.enum(["off", "named", "everyone"]),
    businessSlugs: z.string().max(20000, "Too many businesses."),
    reason: z.string().trim().min(1, "A reason is required.").max(500, "Reason must be 500 characters or fewer."),
  })
  .superRefine((v, ctx) => {
    if (v.audience === "named" && v.businessSlugs.trim() === "") {
      ctx.addIssue({ code: "custom", path: ["businessSlugs"], message: "Name at least one business." });
    }
  });
export type SetLaunchFeatureInput = z.input<typeof setLaunchFeatureSchema>;

export async function setLaunchFeature(input: SetLaunchFeatureInput): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireSuperadmin();
  const parsed = setLaunchFeatureSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input." };
  const { key, audience, businessSlugs, reason } = parsed.data;

  const existing = (await listFeatureFlags()).find((flag) => flag.featureKey === key);
  if (audience === "off" && !existing) return { ok: true };

  // Created off, so nobody sees the feature before its audience is set.
  let id = existing?.id;
  const description = existing?.description ?? getLaunchFeature(key)?.name ?? "";
  if (!id) {
    const created = await createFeatureFlag({
      featureKey: key,
      description,
      enabled: false,
      effectiveFrom: "",
      effectiveTo: "",
      scopeType: "global",
      scopePlanId: "",
      scopeModuleKey: "",
      scopeCountryCode: "",
      reason,
    });
    if (!created.ok) return { ok: false, error: Object.values(created.fieldErrors)[0] ?? "Couldn't create the flag." };
    id = created.id;
  }

  if (audience !== "off") {
    const rollout = await setFeatureFlagRollout({
      id,
      stage: audience === "everyone" ? "all" : "internal",
      percentage: 0,
      businessSlugs: audience === "named" ? businessSlugs : "",
      planKeys: [],
      reason,
    });
    if (!rollout.ok) return { ok: false, error: rollout.error };
  }

  // The window is cleared too: "on" here means on now, "off" means off until changed.
  const updated = await updateFeatureFlag({
    id,
    description,
    enabled: audience !== "off",
    effectiveFrom: "",
    effectiveTo: "",
    reason,
  });
  return updated.ok ? { ok: true } : { ok: false, error: updated.error };
}
