/** PLATFORM-P0-02.2: the dashboard's Configuration health shows each setting's real state. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  requireSuperadmin: vi.fn(),
  keys: vi.fn(),
  providers: vi.fn(),
  countries: vi.fn(),
  packs: vi.fn(),
  plans: vi.fn(),
  flags: vi.fn(),
  whatsapp: { data: [] as { status: string }[] | null, error: null as Error | null },
}));

vi.mock("../rbac/platform-admin", () => ({ requireSuperadmin: h.requireSuperadmin }));
vi.mock("./platform-keys", () => ({ getPlatformKeysOverview: h.keys }));
vi.mock("../billing/provider-config", async (original) => ({
  ...(await original<typeof import("../billing/provider-config")>()),
  loadProviderConfigs: h.providers,
}));
vi.mock("./platform-compliance", () => ({ listComplianceCountries: h.countries, listCompliancePacks: h.packs }));
vi.mock("./platform-plans", () => ({ listPlatformPlans: h.plans }));
vi.mock("./platform-feature-flags", async (original) => ({
  ...(await original<typeof import("./platform-feature-flags")>()),
  listFeatureFlags: h.flags,
}));
vi.mock("../db/admin", () => ({
  createAdminClient: () => {
    const query = { select: () => query, eq: () => query, then: (resolve: (value: unknown) => void) => resolve(h.whatsapp) };
    return { from: () => query };
  },
}));

const { getConfigurationHealth } = await import("./platform-dashboard-queries");

const SMTP = ["SMTP_HOST", "SMTP_USERNAME", "SMTP_PASSWORD", "SMTP_FROM_EMAIL"];
const WHATSAPP_APP = ["CRM_WHATSAPP_APP_SECRET", "CRM_WHATSAPP_WEBHOOK_VERIFY_TOKEN"];
const keysWith = (set: string[], ai = { onPlatform: false, inDeployment: false }) => ({
  ai,
  keys: [...SMTP, ...WHATSAPP_APP].map((name) => ({ name, state: set.includes(name) ? "platform" : "unset", shown: "••••HINT" })),
});
const razorpay = (overrides = {}) => ({ provider: "razorpay", enabled: true, environment: "live", publicKey: "rzp_live_PUBLIC", secretKey: "SECRET_VALUE", ...overrides });
const flag = (overrides = {}) => ({ enabled: true, effectiveFrom: null, effectiveTo: null, ...overrides });

async function health() {
  return Object.fromEntries((await getConfigurationHealth()).map((item) => [item.key, item]));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.requireSuperadmin.mockResolvedValue(undefined);
  h.keys.mockResolvedValue(keysWith([]));
  for (const read of [h.providers, h.countries, h.packs, h.plans, h.flags]) read.mockResolvedValue([]);
  h.whatsapp = { data: [], error: null };
});

describe("getConfigurationHealth", () => {
  it("says not configured when nothing is set", async () => {
    const items = await getConfigurationHealth();
    expect(items).toHaveLength(7);
    expect(new Set(items.map((item) => item.status))).toEqual(new Set(["not_configured"]));
  });

  it("says configured when everything is set, and reveals no key", async () => {
    h.keys.mockResolvedValue(keysWith([...SMTP, ...WHATSAPP_APP], { onPlatform: true, inDeployment: false }));
    h.providers.mockResolvedValue([razorpay()]);
    h.countries.mockResolvedValue([{ countryCode: "IN", enabled: true }]);
    h.packs.mockResolvedValue([{ countryCode: "IN", enabled: true }]);
    h.plans.mockResolvedValue([{ status: "active" }, { status: "draft" }]);
    h.flags.mockResolvedValue([flag()]);
    h.whatsapp.data = [{ status: "connected" }];

    const items = await getConfigurationHealth();
    expect(new Set(items.map((item) => item.status))).toEqual(new Set(["configured"]));
    expect(items.find((item) => item.key === "subscription_plans")?.detail).toBe("1 of 2 active");
    expect(JSON.stringify(items)).not.toMatch(/SECRET_VALUE|rzp_live|HINT/);
  });

  it("counts the deployment's AI key", async () => {
    h.keys.mockResolvedValue(keysWith([], { onPlatform: false, inDeployment: true }));
    expect((await health()).ai_providers).toMatchObject({ status: "configured", detail: "Using the key set in the deployment" });
  });

  it.each(SMTP)("needs %s before email counts as configured", async (missing) => {
    h.keys.mockResolvedValue(keysWith(SMTP.filter((name) => name !== missing)));
    expect((await health()).email?.status).toBe("not_configured");
  });

  it("needs a payment provider that checkout could use, and says when it is in test mode", async () => {
    h.providers.mockResolvedValue([razorpay({ enabled: false }), razorpay({ secretKey: null })]);
    expect((await health()).payment_provider?.status).toBe("not_configured");
    h.providers.mockResolvedValue([razorpay({ environment: "test" })]);
    expect((await health()).payment_provider).toMatchObject({ status: "configured", detail: "Razorpay (test mode)" });
  });

  it("counts a business's own WhatsApp number without the shared Meta app", async () => {
    h.whatsapp.data = [{ status: "connected" }];
    expect((await health()).whatsapp).toMatchObject({ status: "configured", detail: "1 connected" });
  });

  it("doesn't count a WhatsApp number that needs signing in again, and says so", async () => {
    h.whatsapp.data = [{ status: "reauthorization_required" }, { status: "disconnected" }];
    expect((await health()).whatsapp).toMatchObject({ status: "not_configured", detail: "0 connected, 1 needs attention" });
  });

  it("doesn't count a pack in a switched-off country, or a flag outside its dates", async () => {
    h.countries.mockResolvedValue([{ countryCode: "IN", enabled: false }]);
    h.packs.mockResolvedValue([{ countryCode: "IN", enabled: true }]);
    h.flags.mockResolvedValue([flag({ effectiveTo: "2020-01-01T00:00:00Z" })]);
    const items = await health();
    expect(items.country_packs).toMatchObject({ status: "not_configured", detail: "0 of 1 enabled" });
    expect(items.feature_flags).toMatchObject({ status: "not_configured", detail: "0 of 1 on now" });
  });

  it("says unavailable, not 'not configured', for only what couldn't be read", async () => {
    h.keys.mockRejectedValue(new Error("keys: INTERNAL_DETAIL"));
    h.whatsapp = { data: null, error: new Error("crm: INTERNAL_DETAIL") };
    h.plans.mockResolvedValue([{ status: "active" }]);
    const items = await health();
    for (const key of ["ai_providers", "email", "whatsapp"]) expect(items[key]?.status, key).toBe("unavailable");
    expect(items.subscription_plans?.status).toBe("configured");
    expect(items.payment_provider?.status).toBe("not_configured");
    expect(JSON.stringify(items)).not.toContain("INTERNAL_DETAIL");
  });
});
