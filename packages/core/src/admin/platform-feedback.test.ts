import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "../test-support/fake-supabase";

/** PLATFORM-P1-19.1: the portal's side of user feedback. */
const h = vi.hoisted(() => ({ requireSuperadmin: vi.fn(), createAdminClient: vi.fn(), rpc: vi.fn() }));
vi.mock("../rbac/platform-admin", () => ({ requireSuperadmin: h.requireSuperadmin }));
vi.mock("../db/admin", () => ({ createAdminClient: h.createAdminClient }));
vi.mock("../db/server", () => ({ createClient: async () => ({ rpc: h.rpc }) }));

const { getFeedback, listFeedback, setFeedbackEnabled } = await import("./platform-feedback");

beforeEach(() => {
  vi.clearAllMocks();
  h.requireSuperadmin.mockResolvedValue(undefined);
  h.rpc.mockResolvedValue({ error: null });
});

describe("listFeedback", () => {
  it("names each sender and business, and says when an account is gone", async () => {
    const tables: Record<string, unknown> = {
      feedback_settings: { enabled: true },
      user_feedback: [
        { id: "f1", kind: "complaint", user_id: "u1", business_id: "b1", message: "Hi", page: "/acme", created_at: "2026-12-25T00:00:00Z", ticket_number: "ARK-95" },
        { id: "f2", kind: "feedback", user_id: null, business_id: null, message: "Bye", page: null, created_at: "2026-12-24T00:00:00Z", ticket_number: null },
      ],
      user_profiles: [{ id: "u1", full_name: "Ravi", email: "ravi@example.in" }],
      businesses: [{ id: "b1", name: "Acme" }],
    };
    h.createAdminClient.mockReturnValue(createFakeSupabase({ query: (call) => ({ data: tables[call.table], error: null, count: 2 }) }));
    const result = await listFeedback();
    expect(result).toMatchObject({ enabled: true, total: 2 });
    expect(result.entries.map((e) => [e.kind, e.sender, e.businessName, e.ticket])).toEqual([
      ["complaint", { name: "Ravi", email: "ravi@example.in" }, "Acme", "ARK-95"],
      ["feedback", null, null, null],
    ]);
  });

  it("fails loudly instead of showing an empty inbox when the read fails", async () => {
    h.createAdminClient.mockReturnValue(createFakeSupabase({ query: () => ({ data: null, error: new Error("denied") }) }));
    await expect(listFeedback()).rejects.toThrow("denied");
  });
});

describe("getFeedback", () => {
  it("finds nothing for an address that isn't a message's id, without asking the database", async () => {
    expect(await getFeedback("not-an-id")).toBeNull();
    expect(h.createAdminClient).not.toHaveBeenCalled();
  });
});

describe("a non-superadmin", () => {
  it("can neither read feedback nor turn it off", async () => {
    h.requireSuperadmin.mockRejectedValue(new Error("Forbidden"));
    await expect(listFeedback()).rejects.toThrow("Forbidden");
    await expect(getFeedback("11111111-1111-4111-8111-111111111111")).rejects.toThrow("Forbidden");
    await expect(setFeedbackEnabled({ enabled: false, reason: "x" })).rejects.toThrow("Forbidden");
    expect(h.createAdminClient).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalled();
  });
});

describe("setFeedbackEnabled", () => {
  it("needs a reason, and reports a refused change", async () => {
    expect((await setFeedbackEnabled({ enabled: false, reason: " " })).ok).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
    h.rpc.mockResolvedValueOnce({ error: { message: "no" } });
    expect(await setFeedbackEnabled({ enabled: false, reason: "spam" })).toEqual({ ok: false, error: "no" });
    expect(await setFeedbackEnabled({ enabled: false, reason: "spam" })).toEqual({ ok: true });
  });
});
