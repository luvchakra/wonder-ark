import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  requireModule: vi.fn(),
  conversation: null as Record<string, unknown> | null,
  accounts: [] as Record<string, unknown>[],
  record: vi.fn(),
  failed: vi.fn(),
  attach: vi.fn(),
  send: vi.fn(),
  audit: vi.fn(),
}));
vi.mock("@cofounderai/core/rbac/require-permission", () => ({ requirePermission: h.requirePermission }));
vi.mock("@cofounderai/core/licensing/queries", () => ({ requireModule: h.requireModule }));
vi.mock("@cofounderai/core/audit/mutations", () => ({ writeAuditLog: h.audit }));
vi.mock("../interactions/queries", () => ({ getConversationById: async () => h.conversation }));
vi.mock("../interactions/mutations", () => ({ recordInteraction: h.record, markInteractionFailed: h.failed, attachOutboundMessageId: h.attach }));
vi.mock("../channel-accounts/send-message", () => ({ sendCrmChannelMessage: h.send }));
vi.mock("../../db/server", () => ({
  createClient: async () => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq"]) q[m] = () => q;
    q.then = (resolve: (v: unknown) => void) => resolve({ data: h.accounts, error: null });
    return { from: () => q, auth: { getUser: async () => ({ data: { user: { id: "u-1" } } }) } };
  },
}));

const { sendSocialReply } = await import("./messaging");

const inbound = (over: object = {}) => ({
  id: "in-1",
  direction: "inbound",
  interaction_type: "message",
  occurred_at: new Date().toISOString(),
  external_actor_id: "cust-1",
  external_message_id: "m-1",
  status: "received",
  metadata: { channelAccountId: "acc-2" },
  ...over,
});
const account = (id: string) => ({ id, external_account_id: `ext-${id}`, access_token_encrypted: `enc-${id}` });

beforeEach(() => {
  vi.clearAllMocks();
  h.requirePermission.mockResolvedValue(undefined);
  h.conversation = { id: "conv-1", party_id: null, primary_channel: "instagram", interactions: [inbound()] };
  h.accounts = [account("acc-1"), account("acc-2")];
  h.record.mockImplementation(async (_b: string, input: { metadata: object }) => ({ id: "out-1", metadata: input.metadata }));
  h.send.mockResolvedValue({ ok: true, providerMessageId: "mid-9" });
});

describe("sendSocialReply (CRM-META-APP-01)", () => {
  it("needs permission to send before anything else", async () => {
    h.requirePermission.mockRejectedValue(new Error("FORBIDDEN"));
    await expect(sendSocialReply("biz-1", "conv-1", "Hi")).rejects.toThrow("FORBIDDEN");
    expect(h.record).not.toHaveBeenCalled();
    expect(h.send).not.toHaveBeenCalled();
  });

  it("sends from the account the customer wrote to", async () => {
    expect(await sendSocialReply("biz-1", "conv-1", "Hi")).toEqual({ ok: true, interactionId: "out-1" });
    expect(h.send).toHaveBeenCalledWith("instagram", "ext-acc-2", "enc-acc-2", "cust-1", "Hi");
    expect(h.attach).toHaveBeenCalledWith("biz-1", "out-1", "mid-9");
  });

  it("refuses rather than guess between accounts", async () => {
    h.conversation!.interactions = [inbound({ metadata: {} })];
    expect((await sendSocialReply("biz-1", "conv-1", "Hi")).ok).toBe(false);
    expect(h.send).not.toHaveBeenCalled();
  });

  it("sends nothing once Meta's window has closed", async () => {
    h.conversation!.interactions = [inbound({ occurred_at: "2026-01-01T00:00:00Z" })];
    expect((await sendSocialReply("biz-1", "conv-1", "Hi")).ok).toBe(false);
    expect(h.record).not.toHaveBeenCalled();
  });

  it("records a refusal as failed, never as sent", async () => {
    h.send.mockResolvedValue({ ok: false, error: "Meta refused" });
    expect(await sendSocialReply("biz-1", "conv-1", "Hi")).toEqual({ ok: false, error: "Meta refused" });
    expect(h.failed).toHaveBeenCalledWith("biz-1", "out-1", "Meta refused");
    expect(h.audit).not.toHaveBeenCalled();
  });

  it("answers a comment privately, once", async () => {
    h.conversation!.interactions = [inbound({ interaction_type: "comment", external_message_id: "c-1" })];
    await sendSocialReply("biz-1", "conv-1", "Hi");
    expect(h.send).toHaveBeenCalledWith("instagram", "ext-acc-2", "enc-acc-2", { commentId: "c-1" }, "Hi");

    // A second click finds the first attempt's row.
    h.send.mockClear();
    h.record.mockResolvedValue({ id: "out-1", metadata: { attemptId: "someone-elses" } });
    expect((await sendSocialReply("biz-1", "conv-1", "Hi")).ok).toBe(false);
    expect(h.send).not.toHaveBeenCalled();
  });

  it("refuses text longer than Instagram takes", async () => {
    expect((await sendSocialReply("biz-1", "conv-1", "a".repeat(1001))).ok).toBe(false);
    expect(h.send).not.toHaveBeenCalled();
  });
});
