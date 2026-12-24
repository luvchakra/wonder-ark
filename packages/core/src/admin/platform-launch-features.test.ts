import { beforeEach, describe, expect, it, vi } from "vitest";

/** PLATFORM-P1-16.1 -- the superadmin's one control per launch feature. */
const h = vi.hoisted(() => ({
  requireSuperadmin: vi.fn(), list: vi.fn(), create: vi.fn(), update: vi.fn(), rollout: vi.fn(),
}));
vi.mock("../rbac/platform-admin", () => ({ requireSuperadmin: h.requireSuperadmin }));
vi.mock("./platform-feature-flags", () => ({ listFeatureFlags: h.list, createFeatureFlag: h.create, updateFeatureFlag: h.update }));
vi.mock("./platform-feature-rollout", () => ({ setFeatureFlagRollout: h.rollout }));

const { setLaunchFeature } = await import("./platform-launch-features");
const input = { key: "crm_reviews", audience: "everyone" as const, businessSlugs: "", reason: "ready" };

beforeEach(() => {
  vi.resetAllMocks();
  h.list.mockResolvedValue([]);
  h.create.mockResolvedValue({ ok: true, id: "f1" });
  h.update.mockResolvedValue({ ok: true });
  h.rollout.mockResolvedValue({ ok: true });
});

describe("setLaunchFeature", () => {
  it("does nothing for someone who is not a superadmin", async () => {
    h.requireSuperadmin.mockRejectedValue(new Error("no"));
    await expect(setLaunchFeature(input)).rejects.toThrow("no");
    expect(h.create).not.toHaveBeenCalled();
  });

  it("creates the flag off, sets who sees it, and only then switches it on", async () => {
    expect(await setLaunchFeature(input)).toEqual({ ok: true });
    expect(h.create).toHaveBeenCalledWith(expect.objectContaining({ featureKey: "crm_reviews", enabled: false, scopeType: "global" }));
    expect(h.rollout).toHaveBeenCalledWith(expect.objectContaining({ id: "f1", stage: "all" }));
    expect(h.update).toHaveBeenCalledWith(expect.objectContaining({ id: "f1", enabled: true }));
    expect(h.rollout.mock.invocationCallOrder[0]!).toBeLessThan(h.update.mock.invocationCallOrder[0]!);
  });

  it("limits it to the named businesses", async () => {
    await setLaunchFeature({ ...input, audience: "named", businessSlugs: "acme" });
    expect(h.rollout).toHaveBeenCalledWith(expect.objectContaining({ stage: "internal", businessSlugs: "acme" }));
  });

  it("does not switch it on when the audience can't be saved", async () => {
    h.rollout.mockResolvedValue({ ok: false, error: "No business called acme." });
    expect(await setLaunchFeature({ ...input, audience: "named", businessSlugs: "acme" })).toEqual({ ok: false, error: "No business called acme." });
    expect(h.update).not.toHaveBeenCalled();
  });

  it("hides one that is on and leaves its audience alone", async () => {
    h.list.mockResolvedValue([{ id: "f9", featureKey: "crm_reviews", description: "Google reviews" }]);
    await setLaunchFeature({ ...input, audience: "off" });
    expect(h.create).not.toHaveBeenCalled();
    expect(h.rollout).not.toHaveBeenCalled();
    expect(h.update).toHaveBeenCalledWith(expect.objectContaining({ id: "f9", enabled: false }));
  });

  it("refuses an unknown feature, no reason, and no businesses named", async () => {
    expect((await setLaunchFeature({ ...input, key: "made_up" })).ok).toBe(false);
    expect((await setLaunchFeature({ ...input, reason: " " })).ok).toBe(false);
    expect((await setLaunchFeature({ ...input, audience: "named" })).ok).toBe(false);
    expect(h.create).not.toHaveBeenCalled();
  });
});
