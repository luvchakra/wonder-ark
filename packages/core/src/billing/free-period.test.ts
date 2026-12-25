import { afterEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ manager: vi.fn(async () => ({ userId: "u1", businessId: "biz-1" })), admin: vi.fn(), providers: vi.fn() }));
vi.mock("./access", () => ({ requireBillingManager: h.manager }));
vi.mock("../db/admin", () => ({ createAdminClient: h.admin }));
vi.mock("./provider-config", async (original) => ({ ...(await original<object>()), loadProviderConfigs: h.providers }));

const { assertModuleActivationAllowed, isSubscriptionCheckoutLive } = await import("./license-gate");
const { changePlan } = await import("./manage");

afterEach(() => vi.clearAllMocks());

/** PLATFORM-P1-20.1: free until the payment plans are published, even with payment keys saved. */
describe("free use until the plans are published", () => {
  it("lets a billing manager turn on any module, whatever the plan", async () => {
    expect(await isSubscriptionCheckoutLive()).toBe(false);
    await expect(assertModuleActivationAllowed("biz-1", "crm")).resolves.toBeUndefined();
    expect(h.providers).not.toHaveBeenCalled();
  });

  it("still refuses someone who can't manage billing", async () => {
    h.manager.mockRejectedValueOnce(new Error("Only account owners and admins can manage billing."));
    await expect(assertModuleActivationAllowed("biz-1", "crm")).rejects.toThrow(/owners and admins/);
  });

  it("refuses a plan change before touching the subscription", async () => {
    await expect(changePlan("biz-1", "plan-pro", "month")).rejects.toThrow(/free to use until 31 March 2027/);
    expect(h.admin).not.toHaveBeenCalled();
  });
});
