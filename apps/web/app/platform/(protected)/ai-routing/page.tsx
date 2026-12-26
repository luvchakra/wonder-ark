import { brandName } from "@cofounderai/core/lib/brand";
import {
  getAiProviderRouting,
  listAiProviderRoutingOptions,
  listAiRoutesInUse,
} from "@cofounderai/core/admin/platform-ai-provider-routing";
import { Badge } from "@cofounderai/core/ui/badge";
import { RoutingConfigDialog } from "./routing-config-dialog";

/**
 * PLATFORM-P0-09.3 ("Provider Routing", docs/plan/09-PLATFORM-ADMIN-PORTAL-BACKLOG.md §13).
 * Shows the policy, and what each AI area gets from it right now: a chosen provider with no
 * usable key is passed over, so the two can differ.
 *
 * A single settings surface, not a list of rows -- there is exactly one routing policy
 * (singleton `platform.ai_provider_routing` row), so this page has no table/mobile-card
 * split to make (CLAUDE.md development principle #12 applies to a page whose *primary*
 * content is a table of many rows; the up-to-five module overrides here are shown as
 * stacked labeled rows either way, already narrow-screen-safe without a table at all).
 */
export default async function PlatformAiRoutingPage() {
  const [routing, options] = await Promise.all([getAiProviderRouting(), listAiProviderRoutingOptions()]);
  const inUse = await listAiRoutesInUse(options.modules);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">AI Provider Routing</h1>
        <p className="text-sm text-zinc-400">
          Which AI provider {brandName()}&apos;s own keys use. A provider that is off or has no key is skipped, and a
          business&apos;s own AI key always comes first.
        </p>
      </div>

      <div className="flex flex-col gap-4 rounded-2xl border border-zinc-800 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-col gap-3 text-sm">
            <Field label="Default provider" value={routing.defaultProvider ? labelFor(routing.defaultProvider, options) : null} />
            <Field label="Default model" value={routing.defaultModel ?? "Chosen per feature"} />
            <Field label="Fallback provider" value={routing.fallbackProvider ? labelFor(routing.fallbackProvider, options) : null} />
          </div>
          <RoutingConfigDialog routing={routing} options={options} />
        </div>

        <div className="border-t border-zinc-800 pt-3">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-zinc-500">Module overrides</p>
          {routing.moduleOverrides.length === 0 ? (
            <p className="text-sm text-zinc-500">No module-specific overrides -- every module uses the default provider.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {routing.moduleOverrides.map((override) => (
                <li
                  key={override.moduleKey}
                  className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 px-3 py-2 text-sm"
                >
                  <span className="text-zinc-100">{override.moduleName}</span>
                  <Badge variant="secondary">{labelFor(override.provider, options)}</Badge>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="border-t border-zinc-800 pt-3">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-zinc-500">In use now</p>
          <ul aria-label="In use now" className="flex flex-col gap-2 text-sm">
            {inUse.map((area) => (
              <li key={area.name} className="flex items-center justify-between gap-2">
                <span className="text-zinc-100">{area.name}</span>
                <span className="text-right text-zinc-400">
                  {area.provider ? labelFor(area.provider, options) : "No usable key"}
                  {area.model ? ` · ${area.model}` : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function labelFor(provider: string, options: Awaited<ReturnType<typeof listAiProviderRoutingOptions>>): string {
  return options.providers.find((p) => p.provider === provider)?.label ?? provider;
}

function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs uppercase tracking-wide text-zinc-500">{label}</span>
      <span className="text-zinc-100">{value ?? <span className="text-zinc-500">Not set</span>}</span>
    </div>
  );
}
