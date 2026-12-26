import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ claim: vi.fn(), finish: vi.fn(), send: vi.fn(), alert: vi.fn(), payload: null as unknown }));
vi.mock("@cofounderai/core/admin/crash-alerts", () => ({ reportCrash: h.alert }));
vi.mock("@cofounderai/core/email/auth-email", () => ({ claimAuthEmail: h.claim, finishAuthEmail: h.finish, readAuthEmail: () => h.payload, sendAuthEmail: h.send }));

import { POST } from "./route";

const post = (headers: Record<string, string> = { "x-auth-email-id": "id-1" }) =>
  POST(new Request("https://ark.example.com/api/webhooks/auth-email", { method: "POST", body: "{}", headers }));

beforeEach(() => {
  vi.resetAllMocks();
  h.payload = { email_data: { email_action_type: "signup" } };
  h.claim.mockResolvedValue(true);
  h.send.mockResolvedValue({ status: "sent", messageId: "<m1>" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("ARK-83: the account email route", () => {
  it("sends nothing that the database didn't queue, or that was already taken", async () => {
    expect((await post({})).status).toBe(401);
    h.claim.mockResolvedValue(false);
    expect((await post()).status).toBe(401);
    expect(h.send).not.toHaveBeenCalled();
    expect(h.finish).not.toHaveBeenCalled();
  });

  it("notes the mail server's answer", async () => {
    expect((await post()).status).toBe(200);
    expect(h.finish).toHaveBeenCalledWith("id-1", { status: "sent", messageId: "<m1>" });
    expect(h.alert).not.toHaveBeenCalled();
  });

  it.each([
    ["the mail server refused it", () => h.send.mockResolvedValue({ status: "failed", reason: "refused" }), "failed"],
    ["the outcome is unknown", () => h.send.mockResolvedValue({ status: "unknown", reason: "ended early" }), "unknown"],
    ["writing it broke", () => h.send.mockRejectedValue(new Error("me@example.com")), "failed"],
    ["the content can't be read", () => (h.payload = null), "failed"],
  ])("notes it and tells operators when %s", async (_, arrange, status) => {
    arrange();
    await post();
    expect(h.finish).toHaveBeenCalledWith("id-1", expect.objectContaining({ status }));
    expect(h.alert).toHaveBeenCalledWith(expect.objectContaining({ error: expect.objectContaining({ name: "AccountEmailNotSent", message: expect.not.stringContaining("@") }) }));
  });
});
