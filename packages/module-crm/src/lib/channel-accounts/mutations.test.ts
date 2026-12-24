import { beforeEach, describe, expect, it, vi } from "vitest";

// CRM-SEC-CHANNELS-01: connecting, disconnecting and configuring a channel account (and
// creating or toggling a channel) need `channel_connections.manage`, checked before any
// write -- not only CRM membership.

const h = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  requireModule: vi.fn(),
  from: vi.fn(),
  checkMetaPage: vi.fn(),
}));
vi.mock("@cofounderai/core/rbac/require-permission", () => ({ requirePermission: h.requirePermission }));
vi.mock("@cofounderai/core/licensing/queries", () => ({ requireModule: h.requireModule }));
vi.mock("@cofounderai/core/crypto/api-key", () => ({ encryptApiKey: (v: string) => `enc:${v}` }));
vi.mock("@cofounderai/core/audit/mutations", () => ({ writeAuditLog: vi.fn(async () => {}) }));
vi.mock("../meta/connect-page", () => ({ checkMetaPage: h.checkMetaPage }));
vi.mock("../../db/server", () => ({
  createClient: async () => ({ from: h.from, auth: { getUser: async () => ({ data: { user: { id: "u-1" } } }) } }),
}));

const { connectMetaAccount, disconnectChannelAccount, setInstantReplyMode } = await import("./mutations");
const { createChannel, setChannelActive } = await import("../channels/mutations");

function chain(result: unknown) {
  const b: Record<string, unknown> = {};
  for (const m of ["update", "eq", "select"]) b[m] = vi.fn(() => b);
  b.insert = vi.fn(async () => ({ error: null }));
  b.maybeSingle = vi.fn(async () => ({ data: { id: "acc-1", provider: "instagram", instant_reply_mode: "off" }, error: null }));
  b.then = (resolve: (v: unknown) => void) => resolve(result);
  return b;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.requirePermission.mockResolvedValue(undefined);
  h.checkMetaPage.mockResolvedValue({ ok: true, externalAccountId: "ig-1", subscribed: true });
  h.from.mockImplementation(() => chain({ data: [{ id: "x" }], error: null }));
});

const refuse = () => h.requirePermission.mockRejectedValue(new Error("FORBIDDEN"));

describe("channel configuration needs channel_connections.manage", () => {
  const calls: [string, () => Promise<void>][] = [
    ["connect an account", async () => void (await connectMetaAccount("biz-1", { channelId: "c", provider: "instagram", accessToken: "t", appSecret: "s" }))],
    ["disconnect an account", () => disconnectChannelAccount("biz-1", "acc-1")],
    ["set instant reply", () => setInstantReplyMode("biz-1", "acc-1", "off" as never)],
    ["create a channel", () => createChannel("biz-1", "social" as never, "Support")],
    ["toggle a channel", () => setChannelActive("biz-1", "chan-1", false)],
  ];

  it.each(calls)("refuses to %s without it, before touching the database", async (_label, run) => {
    refuse();
    await expect(run()).rejects.toThrow("FORBIDDEN");
    expect(h.from).not.toHaveBeenCalled();
  });

  it.each(calls)("checks the permission on the business when it is held (%s)", async (_label, run) => {
    await run();
    expect(h.requirePermission).toHaveBeenCalledWith("biz-1", "channel_connections.manage");
  });

  it("scopes an update to the caller's business, not just the row id", async () => {
    const b = chain({ data: [{ id: "acc-1" }], error: null });
    h.from.mockReturnValue(b);
    await disconnectChannelAccount("biz-1", "acc-1");
    expect(b.eq).toHaveBeenCalledWith("business_id", "biz-1");
  });
});

describe("connectMetaAccount (CRM-META-APP-01)", () => {
  const input = { channelId: "c", provider: "instagram" as const, accessToken: "tok", appSecret: "sec" };

  it("stores the id Meta gave for the token, with the token and App Secret encrypted", async () => {
    const b = chain({ data: [{ id: "acc-1" }], error: null });
    h.from.mockReturnValue(b);
    expect(await connectMetaAccount("biz-1", input)).toEqual({ ok: true, subscribed: true });
    expect(b.eq).toHaveBeenCalledWith("external_account_id", "ig-1");
    expect(b.eq).toHaveBeenCalledWith("business_id", "biz-1");
    expect(b.update).toHaveBeenCalledWith(expect.objectContaining({ access_token_encrypted: "enc:tok", app_secret_encrypted: "enc:sec", status: "connected" }));
  });

  it("writes nothing when Meta refuses the token", async () => {
    h.checkMetaPage.mockResolvedValue({ ok: false, error: "no" });
    expect(await connectMetaAccount("biz-1", input)).toEqual({ ok: false, error: "no" });
    expect(h.from).not.toHaveBeenCalled();
  });

  it("says so when another business already has the account", async () => {
    const b = chain({ data: [], error: null });
    b.insert = vi.fn(() => ({ select: () => ({ single: async () => ({ data: null, error: { code: "23505" } }) }) }));
    h.from.mockReturnValue(b);
    expect(await connectMetaAccount("biz-1", input)).toMatchObject({ ok: false, error: expect.stringContaining("another WonderArk business") });
  });
});
