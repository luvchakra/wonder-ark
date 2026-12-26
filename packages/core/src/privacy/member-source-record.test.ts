import { beforeEach, describe, expect, it, vi } from "vitest";

/** ARK-84: what reaches the database, and that a failure never reaches the sign-up. */
const { rpc, createAdminClient } = vi.hoisted(() => ({ rpc: vi.fn(), createAdminClient: vi.fn() }));
vi.mock("../db/admin", () => ({ createAdminClient }));
const { recordMemberSource } = await import("./member-source-record");

beforeEach(() => {
  vi.clearAllMocks();
  createAdminClient.mockReturnValue({ rpc });
  rpc.mockResolvedValue({ data: true, error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("recordMemberSource", () => {
  it("sends checked values for the given account", async () => {
    expect(await recordMemberSource("u1", '{"source":"youtube","medium":"BAD ONE","campaign":"wa-p1","landing":"/","user":"u2"}')).toBe(true);
    expect(rpc).toHaveBeenCalledWith("record_member_source", { p_user: "u1", p_source: "youtube", p_medium: null, p_campaign: "wa-p1", p_landing: "/" });
  });

  it("still asks with nothing usable, so an invited person counts as share", async () => {
    await recordMemberSource("u1", null);
    expect(rpc).toHaveBeenCalledWith("record_member_source", { p_user: "u1", p_source: null, p_medium: null, p_campaign: null, p_landing: null });
  });

  it("answers false instead of throwing, and logs nothing that was sent", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202", message: "secret-campaign" } });
    expect(await recordMemberSource("u1", '{"source":"x","campaign":"secret-campaign"}')).toBe(false);
    rpc.mockRejectedValueOnce(new Error("secret-campaign"));
    expect(await recordMemberSource("u1", '{"source":"x","campaign":"secret-campaign"}')).toBe(false);
    createAdminClient.mockImplementationOnce(() => { throw new Error("no key"); });
    expect(await recordMemberSource("u1", null)).toBe(false);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("secret-campaign");
  });
});
