import { isFeatureFlagActive, type FeatureFlag } from "@cofounderai/core/admin/platform-feature-flags";
import { rolloutSummary } from "@cofounderai/core/admin/platform-feature-rollout-rules";
import { LAUNCH_FEATURES } from "@cofounderai/core/lib/launch-features";
import { LaunchFeatureDialog } from "./launch-feature-dialog";

const AREAS = ["Discovery", "CRM", "Inventory", "Finance", "Account"] as const;

function statusOf(flag: FeatureFlag): string {
  if (flag.rollout.stage === "all") return "On for everyone";
  if (flag.rollout.stage !== "internal") return rolloutSummary(flag.rollout);
  const count = flag.rolloutBusinessSlugs.length;
  return `On for ${count} ${count === 1 ? "business" : "businesses"}`;
}

/** PLATFORM-P1-16.1 -- what is hidden from businesses for the lean launch, grouped by where
 * it appears. One control per feature: its current state, which opens the dialog. */
export function LaunchFeatures({ flags }: { flags: FeatureFlag[] }) {
  const byKey = new Map(flags.map((flag) => [flag.featureKey, flag]));
  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 className="text-base font-semibold">Launch features</h2>
        <p className="text-sm text-zinc-400">Built, but hidden from businesses until you switch them on.</p>
      </div>
      {AREAS.map((area) => (
        <div key={area} className="flex flex-col gap-1.5">
          <h3 className="text-sm font-medium text-zinc-400">{area}</h3>
          <ul className="divide-y divide-zinc-800 rounded-2xl border border-zinc-800">
            {LAUNCH_FEATURES.filter((feature) => feature.area === area).map((feature) => {
              const flag = byKey.get(feature.key);
              const on = Boolean(flag && isFeatureFlagActive(flag));
              return (
                <li key={feature.key} className="flex items-center justify-between gap-4 px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-zinc-100">{feature.name}</p>
                    <p className="text-xs text-zinc-500">{feature.waitsFor}</p>
                  </div>
                  <LaunchFeatureDialog
                    featureKey={feature.key}
                    name={feature.name}
                    on={on}
                    status={on && flag ? statusOf(flag) : "Hidden"}
                    named={on && flag?.rollout.stage !== "all"}
                    slugs={flag?.rolloutBusinessSlugs.join("\n") ?? ""}
                  />
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
