import { cache } from "react";
import { createAdminClient } from "../db/admin";
import { decryptApiKey } from "../crypto/api-key";
import type { ModuleKey } from "../licensing/types";
import { listProviderModels, modelSupportsWebSearch, type AiProvider } from "./model-registry";
import { getOperationSpec, type AiOperation } from "./operation-registry";

/**
 * The platform's own AI credential — what every business runs on until it brings its own
 * key.
 *
 * Two places can hold one, and until now only the second was ever read:
 *
 *  1. `platform.ai_provider_keys`, set by a superadmin on the Platform Admin portal's
 *     AI Providers page. Encrypted at rest, validated against the provider before it is
 *     stored, and audited with a reason.
 *  2. `PLATFORM_AI_API_KEY`, a deployment environment variable.
 *
 * Both routers (`ai/business-router.ts` and `module-discovery/lib/ai/router.ts`) read only
 * the env var, so a superadmin could configure a key on the admin page, see it saved and
 * validated, and have nothing use it. This is the reader that closes that.
 *
 * The admin-managed key wins because it is the more deliberate act: someone chose a
 * provider in the UI and the platform proved the key worked before storing it. The env var
 * stays as the deployment-level fallback, which is what a fresh environment runs on before
 * anyone has opened the admin page.
 *
 * With more than one provider ready, `platform.ai_provider_routing` (PLATFORM-P0-09.3, the
 * AI Routing page) decides which one serves a call: the module's own provider, then the
 * default, then the fallback. A provider that is off or has no key is passed over, and with
 * nothing usable in the policy the fixed order below applies. The choice is made before the
 * call; a call that fails is not retried on another provider. A business's own connected key
 * never reaches this file, so routing never overrides it.
 */

export interface PlatformAiCredential {
  provider: AiProvider;
  apiKey: string;
  /** Where it came from, so a caller can say so — "the key you set in Admin" and "the
   * deployment's key" are different things to a superadmin debugging a failure. */
  source: "platform_admin" | "environment";
  /** The routing policy's default model, when it applies to this call. Null means the
   * feature's own quality tier picks the model. */
  model: string | null;
}

/** The parts of `platform.ai_provider_routing` a call needs. */
export interface PlatformAiRoutingPolicy {
  default_provider: AiProvider | null;
  default_model: string | null;
  module_overrides: Partial<Record<ModuleKey, AiProvider>> | null;
  fallback_provider: AiProvider | null;
}

/** Rows as the table holds them, joined to whether the provider is switched on. */
export interface PlatformKeyRow {
  provider: AiProvider;
  encrypted_api_key: string;
  enabled: boolean;
}

/**
 * Which stored key to use.
 *
 * A disabled provider is never chosen, however good its key: `enabled` is the switch a
 * superadmin flips to take a provider out of service, and honouring the key anyway would
 * make that switch a lie.
 *
 * With several enabled, the order is fixed rather than arbitrary — an AI call that picks a
 * different provider run to run is impossible to reason about, and `ai_runs` caching keys
 * on the model would thrash. Anthropic first because that is what the env-var fallback has
 * always assumed, so behaviour does not change for a deployment that has both.
 */
const PROVIDER_PRIORITY: AiProvider[] = ["anthropic", "openai", "google"];

export function selectPlatformKey(rows: PlatformKeyRow[]): PlatformKeyRow | null {
  const usable = rows.filter((row) => row.enabled && row.encrypted_api_key);
  for (const provider of PROVIDER_PRIORITY) {
    const match = usable.find((row) => row.provider === provider);
    if (match) return match;
  }
  // A provider this build doesn't rank is still a configured, enabled key — better to use
  // it than to fail as though nothing were configured.
  return usable[0] ?? null;
}

/** The key set in the deployment is an Anthropic key. */
const ENVIRONMENT_PROVIDER: AiProvider = "anthropic";

export interface PlatformAiRoute {
  provider: AiProvider;
  source: PlatformAiCredential["source"];
  /** The stored key to decrypt; null when the deployment's own key is used. */
  encryptedApiKey: string | null;
}

/** Applies the routing policy to the keys that exist. Pure, so the AI Routing page shows
 * exactly what a call would get. */
export function choosePlatformRoute(
  rows: PlatformKeyRow[],
  hasEnvironmentKey: boolean,
  policy: PlatformAiRoutingPolicy | null,
  module: ModuleKey | null,
): PlatformAiRoute | null {
  const stored = (row: PlatformKeyRow): PlatformAiRoute => ({
    provider: row.provider,
    source: "platform_admin",
    encryptedApiKey: row.encrypted_api_key,
  });
  const environment: PlatformAiRoute | null = hasEnvironmentKey
    ? { provider: ENVIRONMENT_PROVIDER, source: "environment", encryptedApiKey: null }
    : null;

  const preferred = [module ? policy?.module_overrides?.[module] : null, policy?.default_provider, policy?.fallback_provider];
  for (const provider of preferred) {
    if (!provider) continue;
    const row = rows.find((r) => r.provider === provider && r.encrypted_api_key);
    if (row?.enabled) return stored(row);
    // A stored key that is switched off means the provider was taken out of service, so the
    // deployment's key doesn't stand in for it here.
    if (!row && environment?.provider === provider) return environment;
  }

  const chosen = selectPlatformKey(rows);
  return chosen ? stored(chosen) : environment;
}

/** The policy's default model belongs to its default provider, so it never follows a call
 * that went to another one. */
export function routedModel(
  policy: PlatformAiRoutingPolicy | null,
  provider: AiProvider,
  requiresWebSearch: boolean,
): string | null {
  const model = policy?.default_model;
  if (!model || policy.default_provider !== provider) return null;
  if (!listProviderModels(provider).includes(model)) return null;
  if (requiresWebSearch && !modelSupportsWebSearch(model)) return null;
  return model;
}

/**
 * Cached per request: several AI operations in one request would otherwise each hit the
 * database.
 *
 * Service-role, because `platform.ai_provider_keys` grants `authenticated` nothing at all
 * — by design, since it holds a live provider credential.
 */
const loadPlatformAiSetup = cache(
  async (): Promise<{ rows: PlatformKeyRow[]; policy: PlatformAiRoutingPolicy | null }> => {
    const supabase = createAdminClient({ schema: "platform" });
    const [{ data: keys, error }, { data: providers, error: providerError }, { data: policy, error: policyError }] =
      await Promise.all([
        supabase.from("ai_provider_keys").select("provider, encrypted_api_key"),
        supabase.from("ai_providers").select("provider, enabled"),
        supabase
          .from("ai_provider_routing")
          .select("default_provider, default_model, module_overrides, fallback_provider")
          .eq("id", true)
          .maybeSingle(),
      ]);
    if (error || providerError) throw error ?? providerError;
    // The keys still work without the policy, so a failed read costs the preference, not the call.
    if (policyError) console.warn("[ai] Could not read the AI routing policy; using the standard provider order.", policyError);

    const enabledBy = new Map(
      ((providers ?? []) as { provider: string; enabled: boolean }[]).map((p) => [p.provider, p.enabled]),
    );
    const rows = ((keys ?? []) as { provider: AiProvider; encrypted_api_key: string }[]).map((row) => ({
      ...row,
      enabled: enabledBy.get(row.provider) ?? false,
    }));
    return { rows, policy: policyError ? null : (policy as PlatformAiRoutingPolicy | null) };
  },
);

/** What one module's AI calls (or, with null, features that belong to no module) use right
 * now on the platform's own keys. For the AI Routing page; never returns a key. */
export async function describePlatformAiRoute(
  module: ModuleKey | null,
): Promise<{ provider: AiProvider; model: string | null } | null> {
  const { rows, policy } = await loadPlatformAiSetup();
  const route = choosePlatformRoute(rows, Boolean(process.env.PLATFORM_AI_API_KEY), policy, module);
  return route && { provider: route.provider, model: routedModel(policy, route.provider, false) };
}

export async function getPlatformAiCredential(operation: AiOperation): Promise<PlatformAiCredential | null> {
  const environmentKey = process.env.PLATFORM_AI_API_KEY;
  const spec = getOperationSpec(operation);
  try {
    const { rows, policy } = await loadPlatformAiSetup();
    const route = choosePlatformRoute(rows, Boolean(environmentKey), policy, spec.module);
    if (!route) return null;
    return {
      provider: route.provider,
      apiKey: route.encryptedApiKey ? decryptApiKey(route.encryptedApiKey) : environmentKey!,
      source: route.source,
      model: routedModel(policy, route.provider, spec.requiresWebSearch),
    };
  } catch (cause) {
    // A missing service-role key, an unreachable database, or an encryption secret that no
    // longer decrypts what was stored: all real, and none of them a reason to lose the
    // environment fallback that would otherwise have worked. Logged rather than thrown,
    // because the caller's question is "is there a key", not "why isn't there".
    console.warn("[ai] Could not read the platform AI key from Platform Admin; falling back to PLATFORM_AI_API_KEY.", cause);
  }
  return environmentKey
    ? { provider: ENVIRONMENT_PROVIDER, apiKey: environmentKey, source: "environment", model: null }
    : null;
}
