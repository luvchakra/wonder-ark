import { beforeEach, describe, expect, it, vi } from "vitest";

/** PLATFORM-P1-19.1: sending feedback, and whether the button shows. */
const h = vi.hoisted(() => ({ rpc: vi.fn(), maybeSingle: vi.fn() }));
vi.mock("../db/server", () => ({
  createClient: async () => ({ rpc: h.rpc, from: () => ({ select: () => ({ maybeSingle: h.maybeSingle }) }) }),
}));

const { submitFeedback, isFeedbackEnabled } = await import("./submit");

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.rpc.mockResolvedValue({ error: null });
});

describe("submitFeedback", () => {
  it("sends the trimmed message with the page's path only", async () => {
    expect(await submitFeedback({ kind: "complaint", message: "  Nice  ", page: "/acme/crm?token=secret#x", businessId: null })).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenCalledWith("submit_feedback", { p_message: "Nice", p_page: "/acme/crm", p_business_id: null, p_kind: "complaint" });
  });

  it("refuses blank and over-long messages without calling the database", async () => {
    expect((await submitFeedback({ kind: "feedback", message: "  ", page: "/x", businessId: null })).ok).toBe(false);
    expect((await submitFeedback({ kind: "feedback", message: "x".repeat(2001), page: "/x", businessId: null })).ok).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("refuses a kind that isn't feedback or a complaint (PLATFORM-P1-19.2)", async () => {
    expect((await submitFeedback({ kind: "praise" as "feedback", message: "Hi", page: "/x", businessId: null })).ok).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["FB001", /turned off/],
    ["FB002", /a lot of messages/],
    ["42501", /wasn't sent/],
  ])("never reports success for a refusal (%s), nor shows the database's own words", async (code, text) => {
    h.rpc.mockResolvedValue({ error: { code, message: "internal detail" } });
    const result = await submitFeedback({ kind: "feedback", message: "Hi", page: "/x", businessId: null });
    expect(result).toEqual({ ok: false, error: expect.stringMatching(text) });
  });
});

describe("isFeedbackEnabled", () => {
  it("follows the switch, and hides the button when it can't be read", async () => {
    h.maybeSingle.mockResolvedValueOnce({ data: { enabled: true }, error: null });
    expect(await isFeedbackEnabled()).toBe(true);
    h.maybeSingle.mockResolvedValueOnce({ data: { enabled: false }, error: null });
    expect(await isFeedbackEnabled()).toBe(false);
    h.maybeSingle.mockResolvedValueOnce({ data: null, error: { code: "42P01" } });
    expect(await isFeedbackEnabled()).toBe(false);
  });
});
