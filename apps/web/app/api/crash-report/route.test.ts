import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ reportCrash: vi.fn(), user: null as { id: string } | null }));
vi.mock("@cofounderai/core/admin/crash-alerts", () => ({ reportCrash: h.reportCrash }));
vi.mock("@cofounderai/core/db/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: h.user } }) } }) }));

const { POST } = await import("./route");
const post = (body: unknown) => POST(new Request("https://app.example/api/crash-report", { method: "POST", body: JSON.stringify(body) }));
const report = { name: "TypeError", stack: "", route: "/[businessSlug]/crm" };

beforeEach(() => {
  h.reportCrash.mockReset();
  h.user = { id: "u1" };
});

describe("POST /api/crash-report (HUB-03)", () => {
  it("refuses someone who isn't signed in", async () => {
    h.user = null;
    expect((await post(report)).status).toBe(401);
    expect(h.reportCrash).not.toHaveBeenCalled();
  });
  it("refuses a malformed or oversized report", async () => {
    expect((await post({ name: 1 })).status).toBe(400);
    expect((await post({ ...report, stack: "x".repeat(4_001) })).status).toBe(400);
    expect(h.reportCrash).not.toHaveBeenCalled();
  });
  it("passes on a valid report as a browser crash", async () => {
    expect((await post(report)).status).toBe(204);
    expect(h.reportCrash).toHaveBeenCalledWith({ source: "browser", error: { name: "TypeError", stack: "" }, route: "/[businessSlug]/crm" });
  });
});
