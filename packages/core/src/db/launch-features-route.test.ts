/**
 * PLATFORM-P1-16.1: the proxy closes the pages of a feature that is not switched on for the
 * business, and only those. Supabase is faked; every module is licensed and permitted.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rpc: vi.fn() }));

function query(table: string) {
  const rows: Record<string, unknown[]> = {
    licenses: ["discovery", "crm", "gst", "inventory", "fsm"].map((module_key) => ({ module_key, status: "active", grace_ends_at: null })),
  };
  const single = async () => ({ data: table === "business_settings" ? { business_id: "b1" } : null, error: null });
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "eq", "in", "order", "limit"]) builder[method] = () => builder;
  builder.maybeSingle = single;
  builder.single = single;
  builder.then = (resolve: (v: unknown) => void) => resolve({ data: rows[table] ?? [], error: null });
  return builder;
}

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: { getClaims: async () => ({ data: { claims: { sub: "user-1" } }, error: null }) },
    from: query,
    rpc: h.rpc,
  }),
}));
vi.mock("./org-host-lookup", () => ({ lookUpOrgHost: vi.fn() }));

const { updateSession } = await import("./middleware");
const flagCalls = () => h.rpc.mock.calls.filter(([name]) => name === "is_feature_enabled_for_business");
const open = async (path: string) =>
  (await updateSession(new NextRequest(`https://ark.example.com${path}`))).headers.get("x-middleware-rewrite") ?? "";

function feature(on: unknown) {
  h.rpc.mockImplementation(async (name: string) => ({ data: name === "is_feature_enabled_for_business" ? on : true, error: null }));
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "publishable";
  delete process.env.BASE_APP_HOST;
});

describe("a launch feature's address", () => {
  it.each([[false], [null]])("answers that it isn't available yet when the flag says %s", async (on) => {
    feature(on);
    const to = await open("/acme/crm/reviews");
    expect(to).toContain("/acme/not-licensed");
    expect(to).toContain("reason=not_released");
    expect(to).toContain("feature=crm_reviews");
    expect(flagCalls()[0]![1]).toEqual({ p_feature_key: "crm_reviews", p_business_id: "b1" });
  });

  it("opens once the feature is on", async () => {
    feature(true);
    expect(await open("/acme/crm/reviews")).not.toContain("not-licensed");
  });

  it("costs other pages nothing", async () => {
    feature(false);
    expect(await open("/acme/finance/backfill")).not.toContain("not-licensed");
    expect(flagCalls()).toEqual([]);
  });
});
