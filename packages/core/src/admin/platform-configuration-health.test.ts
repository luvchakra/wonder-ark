/** PLATFORM-P0-02.2: the dashboard's Configuration health shows each setting's real state. */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const h = vi.hoisted(() => ({
  requireSuperadmin: vi.fn(),
  providers: vi.fn(),
  tables: {} as Record<string, Record<string, unknown>[]>,
  failing: new Set<string>(),
  selected: [] as string[],
}));

vi.mock("../rbac/platform-admin", () => ({ requireSuperadmin: h.requireSuperadmin }));
vi.mock("../billing/provider-config", async (original) => ({
  ...(await original<typeof import("../billing/provider-config")>()),
  loadProviderConfigs: h.providers,
}));
// The signed-in person's own client: an admin listed only by email gets empty lists from it.
vi.mock("../db/server", () => ({
  createClient: () => {
    throw new Error("must read with the service role");
  },
}));
vi.mock("../db/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const query = {
        select: (columns: string) => {
          h.selected.push(`${table}: ${columns}`);
          return query;
        },
        eq: () => query,
        then: (resolve: (value: unknown) => void) =>
          resolve(h.failing.has(table) ? { data: null, error: new Error(`${table}: INTERNAL_DETAIL`) } : { data: h.tables[table] ?? [], error: null }),
      };
      return query;
    },
  }),
}));

const { getConfigurationHealth } = await import("./platform-dashboard-queries");

const SMTP = ["SMTP_HOST", "SMTP_USERNAME", "SMTP_PASSWORD", "SMTP_FROM_EMAIL"];
const WHATSAPP_APP = ["CRM_WHATSAPP_APP_SECRET", "CRM_WHATSAPP_WEBHOOK_VERIFY_TOKEN"];
const named = (names: string[]): Row[] => names.map((name) => ({ name }));
const razorpay = (overrides = {}) => ({ provider: "razorpay", enabled: true, environment: "live", publicKey: "rzp_live_PUBLIC", secretKey: "SECRET_VALUE", ...overrides });
const flag = (overrides = {}) => ({ enabled: true, effective_from: null, effective_to: null, ...overrides });

async function health(env: Record<string, string> = {}) {
  return Object.fromEntries((await getConfigurationHealth(env)).map((item) => [item.key, item]));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.requireSuperadmin.mockResolvedValue(undefined);
  h.providers.mockResolvedValue([]);
  h.tables = {};
  h.failing.clear();
  h.selected = [];
});

describe("getConfigurationHealth", () => {
  it("says not configured when nothing is set", async () => {
    const items = await getConfigurationHealth({});
    expect(items).toHaveLength(7);
    expect(new Set(items.map((item) => item.status))).toEqual(new Set(["not_configured"]));
  });

  it("says configured when everything is set, and neither reads nor reveals a key", async () => {
    h.providers.mockResolvedValue([razorpay()]);
    h.tables = {
      platform_keys: named([...SMTP, ...WHATSAPP_APP]),
      ai_providers: [{ provider: "anthropic", enabled: true }],
      ai_provider_keys: [{ provider: "anthropic" }],
      compliance_countries: [{ country_code: "IN", enabled: true }],
      compliance_packs: [{ country_code: "IN", enabled: true }],
      plans: [{ status: "active" }, { status: "draft" }],
      feature_flags: [flag()],
      channel_connection: [{ status: "connected" }],
    };
    const items = await getConfigurationHealth({ PLATFORM_AI_API_KEY: "SECRET_VALUE" });
    expect(new Set(items.map((item) => item.status))).toEqual(new Set(["configured"]));
    expect(items.find((item) => item.key === "subscription_plans")?.detail).toBe("1 of 2 active");
    expect(JSON.stringify(items)).not.toMatch(/SECRET_VALUE|rzp_live/);
    expect(h.selected.join("\n")).not.toMatch(/encrypted|hint|fingerprint|\*/);
  });

  it("needs a key on an enabled AI provider, or the deployment's key", async () => {
    h.tables = { ai_providers: [{ provider: "anthropic", enabled: false }], ai_provider_keys: [{ provider: "anthropic" }] };
    expect((await health()).ai_providers?.status).toBe("not_configured");
    expect((await health({ PLATFORM_AI_API_KEY: "k" })).ai_providers).toMatchObject({ status: "configured", detail: "Using the key set in the deployment" });
  });

  it.each(SMTP)("needs %s before email counts as configured, from Keys or the deployment", async (missing) => {
    h.tables = { platform_keys: named(SMTP.filter((name) => name !== missing)) };
    expect((await health()).email?.status).toBe("not_configured");
    expect((await health({ [missing]: "set" })).email?.status).toBe("configured");
  });

  it("needs a payment provider that checkout could use, and says when it is in test mode", async () => {
    h.providers.mockResolvedValue([razorpay({ enabled: false }), razorpay({ secretKey: null })]);
    expect((await health()).payment_provider?.status).toBe("not_configured");
    h.providers.mockResolvedValue([razorpay({ environment: "test" })]);
    expect((await health()).payment_provider).toMatchObject({ status: "configured", detail: "Razorpay (test mode)" });
  });

  it("counts a business's own WhatsApp number without the shared Meta app", async () => {
    h.tables = { channel_connection: [{ status: "connected" }] };
    expect((await health()).whatsapp).toMatchObject({ status: "configured", detail: "1 connected" });
  });

  it("doesn't count a WhatsApp number that needs signing in again, and says so", async () => {
    h.tables = { channel_connection: [{ status: "reauthorization_required" }, { status: "disconnected" }] };
    expect((await health()).whatsapp).toMatchObject({ status: "not_configured", detail: "0 connected, 1 needs attention" });
  });

  it("doesn't count a pack in a switched-off country, or a flag outside its dates", async () => {
    h.tables = {
      compliance_countries: [{ country_code: "IN", enabled: false }],
      compliance_packs: [{ country_code: "IN", enabled: true }],
      feature_flags: [flag({ effective_to: "2020-01-01T00:00:00Z" })],
    };
    const items = await health();
    expect(items.country_packs).toMatchObject({ status: "not_configured", detail: "0 of 1 enabled" });
    expect(items.feature_flags).toMatchObject({ status: "not_configured", detail: "0 of 1 on now" });
  });

  it("says unavailable, not 'not configured', for only what couldn't be read", async () => {
    h.failing = new Set(["platform_keys", "ai_providers", "channel_connection"]);
    h.tables = { plans: [{ status: "active" }] };
    const items = await health();
    for (const key of ["ai_providers", "email", "whatsapp"]) expect(items[key]?.status, key).toBe("unavailable");
    expect(items.subscription_plans?.status).toBe("configured");
    expect(items.payment_provider?.status).toBe("not_configured");
    expect(JSON.stringify(items)).not.toContain("INTERNAL_DETAIL");
  });
});
