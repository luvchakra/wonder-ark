import { beforeEach, describe, expect, it, vi } from "vitest";
import { LAUNCH_FEATURE_KEYS } from "../lib/launch-features";

/** PLATFORM-P1-16.1 -- a launch feature shows only when its flag clearly says so. */
const h = vi.hoisted(() => ({ rows: vi.fn(), enabledFor: vi.fn() }));
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: <T,>(fn: T) => fn }));
vi.mock("../db/server", () => ({ createClient: async () => ({ from: () => ({ select: () => ({ in: h.rows }) }) }) }));
vi.mock("../admin/platform-feature-rollout", () => ({ isFeatureEnabledForBusiness: h.enabledFor }));
vi.mock("../admin/platform-feature-flags", () => ({
  isFeatureFlagActive: (f: { enabled: boolean; effectiveTo: string | null }) =>
    f.enabled && (!f.effectiveTo || new Date(f.effectiveTo) > new Date()),
}));

const { getHiddenFeatures, getHiddenFeaturesByBusiness, isFeatureHidden } = await import("./launch-features");
const row = (over: object = {}) => ({
  feature_key: "crm_reviews", enabled: true, effective_from: null, effective_to: null, scope_type: "global", rollout_stage: "all", ...over,
});
const flags = (...data: object[]) => h.rows.mockResolvedValue({ data, error: null });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("getHiddenFeatures", () => {
  it("hides everything when no flag exists", async () => {
    flags();
    expect(await getHiddenFeatures("b1")).toEqual(LAUNCH_FEATURE_KEYS);
  });

  it("shows a feature that is on for everyone, without asking per business", async () => {
    flags(row());
    expect(await isFeatureHidden("crm_reviews", "b1")).toBe(false);
    expect(h.enabledFor).not.toHaveBeenCalled();
  });

  it("hides one that is off or whose window has ended", async () => {
    flags(row({ enabled: false }));
    expect(await isFeatureHidden("crm_reviews", "b1")).toBe(true);
    flags(row({ effective_to: "2020-01-01T00:00:00Z" }));
    expect(await isFeatureHidden("crm_reviews", "b1")).toBe(true);
  });

  it("shows a feature on for named businesses only to them", async () => {
    flags(row({ rollout_stage: "internal" }));
    h.enabledFor.mockImplementation(async (_key: string, id: string) => id === "b1");
    const hidden = await getHiddenFeaturesByBusiness(["b1", "b2"]);
    expect(hidden.b1).not.toContain("crm_reviews");
    expect(hidden.b2).toContain("crm_reviews");
  });

  it("hides everything when the flags can't be read", async () => {
    h.rows.mockResolvedValue({ data: null, error: new Error("down") });
    expect(await getHiddenFeatures("b1")).toEqual(LAUNCH_FEATURE_KEYS);
  });
});
