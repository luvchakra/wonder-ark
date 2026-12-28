import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "../test-support/fake-supabase";

/** PLATFORM-P1-21.3: the portal's side of pilot invites. */
const h = vi.hoisted(() => ({ requireSuperadmin: vi.fn(), createAdminClient: vi.fn(), rpc: vi.fn() }));
vi.mock("../rbac/platform-admin", () => ({ requireSuperadmin: h.requireSuperadmin }));
vi.mock("../db/admin", () => ({ createAdminClient: h.createAdminClient }));
vi.mock("../db/server", () => ({ createClient: async () => ({ rpc: h.rpc }) }));

const { createPilotInvite, listPilots, revokePilotInvite } = await import("./platform-pilots");
const { hashPilotToken } = await import("../auth/pilot-access");
const ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.resetAllMocks();
  h.rpc.mockResolvedValue({ data: ID, error: null });
});

describe("createPilotInvite", () => {
  it("returns the link and gives the database only its hash", async () => {
    const result = await createPilotInvite({ label: " Friends ", maxUses: "5", lastDay: "2999-01-31" });
    if (!result.ok) throw new Error(result.error);
    const token = result.url.split("/invite/pilot/")[1]!;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(h.rpc).toHaveBeenCalledWith("create_pilot_invite", {
      p_token_hash: hashPilotToken(token),
      p_label: "Friends",
      p_max_uses: 5,
      p_expires_at: "2999-01-31T23:59:59+05:30",
    });
    expect(JSON.stringify(h.rpc.mock.calls)).not.toContain(token);
  });

  it("needs a name, and refuses a silly limit or a day that is over", async () => {
    for (const bad of [{ label: " " }, { maxUses: "0" }, { maxUses: "1001" }, { maxUses: "2.5" }, { lastDay: "2020-01-01" }, { lastDay: "soon" }]) {
      expect((await createPilotInvite({ label: "a", maxUses: "", lastDay: "", ...bad })).ok, JSON.stringify(bad)).toBe(false);
    }
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("shows no link when it wasn't saved", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: "denied" } });
    expect(await createPilotInvite({ label: "a", maxUses: "", lastDay: "" })).toEqual({ ok: false, error: "denied" });
  });
});

describe("listPilots", () => {
  it("says whether each link still works, and who joined with it", async () => {
    const link = (over: object) => ({ id: ID, label: "Friends", uses: 1, max_uses: null, expires_at: null, revoked_at: null, created_at: "2026-12-28", ...over });
    const tables: Record<string, unknown[]> = {
      pilot_invites: [link({}), link({ max_uses: 1 }), link({ expires_at: "2020-01-01" }), link({ revoked_at: "2026-12-28", max_uses: 1 })],
      pilot_users: [{ user_id: "u1", invite_id: ID, created_at: "2026-12-28" }],
      user_profiles: [{ id: "u1", full_name: "Asha", email: "asha@example.com" }],
    };
    h.createAdminClient.mockReturnValue(createFakeSupabase({ query: (call) => ({ data: tables[call.table], error: null, count: 1 }) }));
    const result = await listPilots();
    expect(result.invites.map((i) => i.status)).toEqual(["on", "full", "ended", "off"]);
    expect(result.users).toEqual([{ id: "u1", email: "asha@example.com", name: "Asha", invite: "Friends", joinedAt: "2026-12-28" }]);
  });
});

it("nothing here answers anyone but a superadmin", async () => {
  h.requireSuperadmin.mockRejectedValue(new Error("Forbidden"));
  for (const call of [() => listPilots(), () => createPilotInvite({ label: "a", maxUses: "", lastDay: "" }), () => revokePilotInvite(ID)]) {
    await expect(call()).rejects.toThrow("Forbidden");
  }
  expect(h.createAdminClient).not.toHaveBeenCalled();
  expect(h.rpc).not.toHaveBeenCalled();
});
