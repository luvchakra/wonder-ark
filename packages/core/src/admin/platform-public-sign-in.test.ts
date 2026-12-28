import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "../test-support/fake-supabase";

/** PLATFORM-P1-21.1/21.2: the superadmin's switch and waitlist. */
const h = vi.hoisted(() => ({ requireSuperadmin: vi.fn(), list: vi.fn(), create: vi.fn(), update: vi.fn(), createAdminClient: vi.fn() }));
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock("../rbac/platform-admin", () => ({ requireSuperadmin: h.requireSuperadmin }));
vi.mock("../db/admin", () => ({ createAdminClient: h.createAdminClient }));
vi.mock("./platform-feature-flags", () => ({ listFeatureFlags: h.list, createFeatureFlag: h.create, updateFeatureFlag: h.update }));

const { setPublicSignIn } = await import("./platform-public-sign-in");
const { listWaitlist, removeFromWaitlist } = await import("./platform-waitlist");
const ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.resetAllMocks();
  h.list.mockResolvedValue([]);
  h.create.mockResolvedValue({ ok: true, id: "f1" });
  h.update.mockResolvedValue({ ok: true });
});

describe("setPublicSignIn", () => {
  it("saves the switch the first time, and changes it after that", async () => {
    expect(await setPublicSignIn({ open: true, reason: "launch" })).toEqual({ ok: true });
    expect(h.create).toHaveBeenCalledWith(expect.objectContaining({ featureKey: "public_sign_in", enabled: true, scopeType: "global", reason: "launch" }));
    h.list.mockResolvedValue([{ id: "f9", featureKey: "public_sign_in" }]);
    expect(await setPublicSignIn({ open: false, reason: "pause" })).toEqual({ ok: true });
    expect(h.update).toHaveBeenCalledWith(expect.objectContaining({ id: "f9", enabled: false, effectiveFrom: "", effectiveTo: "" }));
  });

  it("needs a reason, and reports a failed save", async () => {
    expect((await setPublicSignIn({ open: true, reason: " " })).ok).toBe(false);
    expect(h.create).not.toHaveBeenCalled();
    h.create.mockResolvedValue({ ok: false, fieldErrors: { featureKey: "denied" } });
    expect(await setPublicSignIn({ open: true, reason: "x" })).toEqual({ ok: false, error: "denied" });
  });
});

describe("the waitlist", () => {
  it("lists addresses with the total, and fails loudly", async () => {
    h.createAdminClient.mockReturnValue(createFakeSupabase({ query: () => ({ data: [{ id: ID, email: "a@b.com", created_at: "2026-12-28" }], error: null, count: 1 }) }));
    expect(await listWaitlist()).toEqual({ total: 1, entries: [{ id: ID, email: "a@b.com", createdAt: "2026-12-28" }] });
    h.createAdminClient.mockReturnValue(createFakeSupabase({ query: () => ({ data: null, error: new Error("denied") }) }));
    await expect(listWaitlist()).rejects.toThrow("denied");
    expect((await removeFromWaitlist(ID)).ok).toBe(false);
  });

  it("nothing here answers anyone but a superadmin", async () => {
    h.requireSuperadmin.mockRejectedValue(new Error("Forbidden"));
    for (const call of [() => setPublicSignIn({ open: true, reason: "x" }), () => listWaitlist(), () => removeFromWaitlist(ID)]) {
      await expect(call()).rejects.toThrow("Forbidden");
    }
    expect(h.createAdminClient).not.toHaveBeenCalled();
    expect(h.create).not.toHaveBeenCalled();
  });
});
