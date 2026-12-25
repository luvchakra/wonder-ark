import { createAdminClient } from "../db/admin";
import { isCheckoutReady, loadProviderConfigs } from "../billing/provider-config";
import type { BillingProviderKey } from "../billing/subscription-types";
import { requireSuperadmin } from "../rbac/platform-admin";
import { isFeatureFlagActive } from "./platform-feature-flags";
import { PLATFORM_AI_KEY_ENV, type PlatformKeyName } from "./platform-key-registry";

/**
 * PLATFORM-P0-02: data for the `/platform` control-plane dashboard
 * (docs/plan/09-PLATFORM-ADMIN-PORTAL-BACKLOG.md §6). Every query here reads across every
 * tenant by design -- the service-role client is correct here (same reasoning
 * `admin/queries.ts`'s own docstring gives), so every function here checks
 * `requireSuperadmin()` itself before it reads (PLATFORM-P0-01.2). The layout's check is
 * not enough on its own: a layout and its page render side by side, so a layout that
 * redirects does not stop the page from fetching.
 */

export type PlatformOverview = {
  businessCount: number;
  activeUserCount: number;
  activeLicenseCount: number;
  licensedModuleCounts: Record<string, number>;
  aiUsage30d: { runCount: number; estimatedCostUsd: number };
  apiUsage: { activeKeyCount: number; requests24h: number };
  openPlatformIssues: number;
};

/** Businesses, active users, active licenses (a proxy for "active subscriptions" -- there
 * is no separate subscription-plan/billing entity yet, see PLATFORM-P0-04), per-module
 * license counts, 30-day AI usage, 24h API usage, and open platform issues (domain events
 * that exhausted their retries). MRR/ARR is deliberately not computed here: nothing in
 * `core` prices a license or a plan yet (`core.business_settings.plan` is a free-text
 * label, not a billing entity) -- fabricating a number would be worse than omitting it. */
export async function getPlatformOverview(): Promise<PlatformOverview> {
  await requireSuperadmin();
  const supabase = createAdminClient({ schema: "core" });

  const [businesses, accountMembers, licenses, aiRuns, apiKeys, rateLimitCounters, failedEvents] =
    await Promise.all([
      supabase.from("businesses").select("id", { count: "exact", head: true }),
      supabase.from("account_members").select("user_id"),
      supabase.from("licenses").select("module_key, status").eq("status", "active"),
      supabase
        .from("ai_runs")
        .select("estimated_cost")
        .gte("created_at", new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()),
      supabase.from("api_keys").select("id", { count: "exact", head: true }).is("revoked_at", null),
      supabase
        .from("api_rate_limit_counters")
        .select("request_count")
        .gte("window_start", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()),
      supabase.from("domain_events").select("id", { count: "exact", head: true }).eq("status", "failed"),
    ]);

  if (businesses.error) throw businesses.error;
  if (accountMembers.error) throw accountMembers.error;
  if (licenses.error) throw licenses.error;
  if (aiRuns.error) throw aiRuns.error;
  if (apiKeys.error) throw apiKeys.error;
  if (rateLimitCounters.error) throw rateLimitCounters.error;
  if (failedEvents.error) throw failedEvents.error;

  const licensedModuleCounts: Record<string, number> = {};
  for (const license of licenses.data) {
    licensedModuleCounts[license.module_key] = (licensedModuleCounts[license.module_key] ?? 0) + 1;
  }

  return {
    businessCount: businesses.count ?? 0,
    activeUserCount: new Set(accountMembers.data.map((m) => m.user_id)).size,
    activeLicenseCount: licenses.data.length,
    licensedModuleCounts,
    aiUsage30d: {
      runCount: aiRuns.data.length,
      estimatedCostUsd: aiRuns.data.reduce((sum, r) => sum + (r.estimated_cost ?? 0), 0),
    },
    apiUsage: {
      activeKeyCount: apiKeys.count ?? 0,
      requests24h: rateLimitCounters.data.reduce((sum, r) => sum + r.request_count, 0),
    },
    openPlatformIssues: failedEvents.count ?? 0,
  };
}

export type ConfigHealthStatus = "configured" | "not_configured" | "unavailable";

export type ConfigHealthItem = {
  key: string;
  label: string;
  /** `unavailable`: the state could not be read, so it is unknown -- never shown as "not configured". */
  status: ConfigHealthStatus;
  detail: string;
};

type ConfigCheck = { key: string; label: string; read: () => Promise<{ configured: boolean; detail: string }> };

const BILLING_PROVIDER_NAMES: Record<BillingProviderKey, string> = { razorpay: "Razorpay", stripe: "Stripe" };

/** "2 of 5 enabled", or what to say when there are none at all. */
function tally(on: number, total: number, word: string, none: string): { configured: boolean; detail: string } {
  return { configured: on > 0, detail: total === 0 ? none : `${on} of ${total} ${word}` };
}

/**
 * PLATFORM-P0-02.2: whether each platform-wide setting is in place, read from the same
 * source the feature itself uses. Only counts, provider names and yes/no states leave this
 * function -- never a key, a hint of one, a mailbox address or an error's own text.
 *
 * Each check stands alone: one that cannot be read reports `unavailable`, and the others
 * still answer. "Configured" means the settings are saved. Nothing is sent or charged to
 * prove they work, and the details say so where that matters.
 *
 * Read with the service role, like the rest of this page: an admin let in by
 * PLATFORM_ADMIN_EMAILS alone has no `platform.admins` row, so the database would hand
 * their own client empty lists, which would read as "none yet".
 */
export async function getConfigurationHealth(env: Record<string, string | undefined> = process.env): Promise<ConfigHealthItem[]> {
  await requireSuperadmin();
  const platform = createAdminClient({ schema: "platform" });
  const rows = async <T>(table: string, columns: string): Promise<T[]> => {
    const { data, error } = await platform.from(table).select(columns);
    if (error) throw error;
    return (data ?? []) as T[];
  };
  // Names only, never the stored value. Shared by the email and WhatsApp checks.
  let savedKeys: Promise<{ name: string }[]> | null = null;
  const isSet = async (...names: PlatformKeyName[]) => {
    savedKeys ??= rows<{ name: string }>("platform_keys", "name");
    const saved = new Set((await savedKeys).map((row) => row.name));
    return names.every((name) => saved.has(name) || Boolean(env[name]?.trim()));
  };

  const checks: ConfigCheck[] = [
    {
      key: "ai_providers",
      label: "AI providers",
      read: async () => {
        const [providers, providerKeys] = await Promise.all([
          rows<{ provider: string; enabled: boolean }>("ai_providers", "provider, enabled"),
          rows<{ provider: string }>("ai_provider_keys", "provider"),
        ]);
        const keyed = new Set(providerKeys.map((row) => row.provider));
        const onPlatform = providers.some((row) => row.enabled && keyed.has(row.provider));
        const inDeployment = Boolean(env[PLATFORM_AI_KEY_ENV]?.trim());
        return {
          configured: onPlatform || inDeployment,
          detail: onPlatform
            ? "An enabled provider has a key"
            : inDeployment
              ? "Using the key set in the deployment"
              : "No enabled provider has a key",
        };
      },
    },
    {
      key: "payment_provider",
      label: "Payment provider",
      read: async () => {
        // The rule checkout itself uses: switched on, with the keys it needs.
        const ready = (await loadProviderConfigs()).filter(isCheckoutReady);
        return {
          configured: ready.length > 0,
          detail:
            ready.length > 0
              ? ready.map((p) => `${BILLING_PROVIDER_NAMES[p.provider]} (${p.environment === "live" ? "live" : "test mode"})`).join(", ")
              : "No provider is switched on with its keys saved",
        };
      },
    },
    {
      key: "email",
      label: "Email",
      read: async () => {
        // SMTP_PORT and SMTP_FROM_NAME have defaults (email/platform-mailer.ts).
        const configured = await isSet("SMTP_HOST", "SMTP_USERNAME", "SMTP_PASSWORD", "SMTP_FROM_EMAIL");
        return {
          configured,
          detail: configured ? "Mailbox details are saved. Sending isn't tested here" : "The SMTP mailbox isn't fully set on Keys",
        };
      },
    },
    {
      key: "whatsapp",
      label: "WhatsApp",
      read: async () => {
        // Each business connects its own number; the platform's shared Meta app is optional.
        const [shared, connections] = await Promise.all([
          isSet("CRM_WHATSAPP_APP_SECRET", "CRM_WHATSAPP_WEBHOOK_VERIFY_TOKEN"),
          createAdminClient({ schema: "crm" })
            .from("channel_connection")
            .select("status")
            .eq("channel", "whatsapp"),
        ]);
        if (connections.error) throw connections.error;
        const statuses = (connections.data as { status: string }[]).map((row) => row.status);
        const working = statuses.filter((status) => status === "connected").length;
        // Same rule as System Health: neither working nor deliberately disconnected.
        const attention = statuses.filter((status) => status !== "connected" && status !== "disconnected").length;
        const parts = [
          working + attention === 0 ? "No business has connected WhatsApp" : `${working} connected`,
          ...(attention > 0 ? [`${attention} ${attention === 1 ? "needs" : "need"} attention`] : []),
          ...(shared ? ["shared Meta app is set"] : []),
        ];
        return { configured: shared || working > 0, detail: parts.join(", ") };
      },
    },
    {
      key: "country_packs",
      label: "Country packs",
      read: async () => {
        const [countries, packs] = await Promise.all([
          rows<{ country_code: string; enabled: boolean }>("compliance_countries", "country_code, enabled"),
          rows<{ country_code: string; enabled: boolean }>("compliance_packs", "country_code, enabled"),
        ]);
        const enabledCountries = new Set(countries.filter((c) => c.enabled).map((c) => c.country_code));
        const on = packs.filter((p) => p.enabled && enabledCountries.has(p.country_code)).length;
        return tally(on, packs.length, "enabled", "No country packs yet");
      },
    },
    {
      key: "subscription_plans",
      label: "Subscription plans",
      read: async () => {
        const plans = await rows<{ status: string }>("plans", "status");
        return tally(plans.filter((p) => p.status === "active").length, plans.length, "active", "No plans yet");
      },
    },
    {
      key: "feature_flags",
      label: "Feature flags",
      read: async () => {
        const flags = await rows<{ enabled: boolean; effective_from: string | null; effective_to: string | null }>(
          "feature_flags",
          "enabled, effective_from, effective_to",
        );
        const on = flags.filter((f) => isFeatureFlagActive({ enabled: f.enabled, effectiveFrom: f.effective_from, effectiveTo: f.effective_to }));
        return tally(on.length, flags.length, "on now", "No feature flags yet");
      },
    },
  ];

  return Promise.all(
    checks.map(async ({ key, label, read }): Promise<ConfigHealthItem> => {
      try {
        const { configured, detail } = await read();
        return { key, label, status: configured ? "configured" : "not_configured", detail };
      } catch (cause) {
        console.error(`[platform-dashboard] Could not check ${key}.`, cause instanceof Error ? cause.message : "unknown error");
        return { key, label, status: "unavailable", detail: "Couldn't be checked just now" };
      }
    }),
  );
}

export type GlobalChange = {
  id: string;
  businessName: string;
  moduleKey: string;
  eventType: string;
  createdAt: string;
};

/** PLATFORM-P0-02.3. `core.license_events` is the only genuinely platform-wide "something
 * changed" ledger that exists yet (module activated/deactivated/reactivated/expired,
 * across every tenant) -- future stories add their own sources (plan changes from
 * PLATFORM-P0-04, flag flips from PLATFORM-P0-08's own audit, announcements from
 * PLATFORM-P0-15) once those exist; this does not fabricate a generic events table ahead
 * of that need. */
export async function getRecentGlobalChanges(limit = 20): Promise<GlobalChange[]> {
  await requireSuperadmin();
  const supabase = createAdminClient({ schema: "core" });
  const { data: events, error } = await supabase
    .from("license_events")
    .select("id, business_id, module_key, event_type, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  if (events.length === 0) return [];

  const businessIds = [...new Set(events.map((e) => e.business_id))];
  const { data: businesses, error: businessesError } = await supabase
    .from("businesses")
    .select("id, name")
    .in("id", businessIds);
  if (businessesError) throw businessesError;
  const nameByBusinessId = new Map(businesses.map((b) => [b.id, b.name]));

  return events.map((e) => ({
    id: e.id,
    businessName: nameByBusinessId.get(e.business_id) ?? "Unknown business",
    moduleKey: e.module_key,
    eventType: e.event_type,
    createdAt: e.created_at,
  }));
}
