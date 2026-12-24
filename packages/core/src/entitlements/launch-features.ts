import { cache } from "react";
import { createClient } from "../db/server";
import { isFeatureFlagActive } from "../admin/platform-feature-flags";
import { isFeatureEnabledForBusiness } from "../admin/platform-feature-rollout";
import { LAUNCH_FEATURE_KEYS, type LaunchFeatureKey } from "../lib/launch-features";

/**
 * PLATFORM-P1-16.1: which launch features (lib/launch-features.ts) are hidden for a business.
 *
 * One read of `platform.feature_flags` answers the common cases (no row, off, on for
 * everyone). Only a flag that is on for some businesses asks the database's own evaluation,
 * `platform.is_feature_enabled_for_business()`. Anything that can't be confirmed as on is
 * hidden: a failed read shows less, never an unreleased page.
 */

type FlagRow = {
  feature_key: string;
  enabled: boolean;
  effective_from: string | null;
  effective_to: string | null;
  scope_type: string;
  rollout_stage: string;
};

const loadFlags = cache(async (): Promise<Map<string, FlagRow>> => {
  try {
    const supabase = await createClient({ schema: "platform" });
    const { data, error } = await supabase
      .from("feature_flags")
      .select("feature_key, enabled, effective_from, effective_to, scope_type, rollout_stage")
      .in("feature_key", [...LAUNCH_FEATURE_KEYS]);
    if (error) throw error;
    return new Map(((data ?? []) as FlagRow[]).map((row) => [row.feature_key, row]));
  } catch (error) {
    console.error("Launch features unavailable, showing the lean app:", error instanceof Error ? error.message : "read failed");
    return new Map();
  }
});

async function isOn(key: LaunchFeatureKey, businessId: string, flags: Map<string, FlagRow>): Promise<boolean> {
  const flag = flags.get(key);
  if (!flag || !isFeatureFlagActive({ enabled: flag.enabled, effectiveFrom: flag.effective_from, effectiveTo: flag.effective_to })) {
    return false;
  }
  if (flag.scope_type === "global" && flag.rollout_stage === "all") return true;
  return isFeatureEnabledForBusiness(key, businessId);
}

export const getHiddenFeatures = cache(async (businessId: string): Promise<LaunchFeatureKey[]> => {
  const flags = await loadFlags();
  const on = await Promise.all(LAUNCH_FEATURE_KEYS.map((key) => isOn(key, businessId, flags)));
  return LAUNCH_FEATURE_KEYS.filter((_, i) => !on[i]);
});

export async function getHiddenFeaturesByBusiness(businessIds: string[]): Promise<Record<string, LaunchFeatureKey[]>> {
  return Object.fromEntries(await Promise.all(businessIds.map(async (id) => [id, await getHiddenFeatures(id)] as const)));
}

export async function isFeatureHidden(key: LaunchFeatureKey, businessId: string): Promise<boolean> {
  return (await getHiddenFeatures(businessId)).includes(key);
}
