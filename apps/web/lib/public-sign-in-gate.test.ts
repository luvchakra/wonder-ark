import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** PLATFORM-P1-21.1: who keeps a new session while sign-in shows "Coming soon". */
const open = vi.hoisted(() => vi.fn());
vi.mock("@cofounderai/core/auth/public-sign-in", () => ({ SIGN_IN_CLOSED_MESSAGE: "Coming soon.", isPublicSignInOpenNow: open }));
const { refuseWhileSignInClosed } = await import("./public-sign-in-gate");

const signOut = vi.fn();
const client = (email: string | null, superadmin: { data: unknown; error: unknown } = { data: false, error: null }, pilot = false) =>
  ({
    auth: { signOut, getUser: async () => ({ data: { user: email ? { email } : null } }) },
    schema: () => ({ rpc: async (fn: string) => (fn === "is_pilot" ? { data: pilot, error: null } : superadmin) }),
  }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  open.mockResolvedValue(false);
  vi.stubEnv("PLATFORM_ADMIN_EMAILS", "owner@example.com");
});
afterEach(() => vi.unstubAllEnvs());

describe("refuseWhileSignInClosed", () => {
  it("ends anyone else's session and says why", async () => {
    expect(await refuseWhileSignInClosed(client("someone@example.com"))).toBe("Coming soon.");
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("keeps a platform admin's, from the deployment's list or the database", async () => {
    expect(await refuseWhileSignInClosed(client("Owner@example.com"))).toBeNull();
    expect(await refuseWhileSignInClosed(client("other@example.com", { data: true, error: null }))).toBeNull();
    expect(signOut).not.toHaveBeenCalled();
  });

  // PLATFORM-P1-21.3
  it("keeps a pilot user's", async () => {
    expect(await refuseWhileSignInClosed(client("pilot@example.com", undefined, true))).toBeNull();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("refuses when it can't tell", async () => {
    expect(await refuseWhileSignInClosed(client("other@example.com", { data: null, error: new Error("down") }))).toBe("Coming soon.");
    expect(await refuseWhileSignInClosed(client(null))).toBe("Coming soon.");
  });

  it("refuses nobody once sign-in is open", async () => {
    open.mockResolvedValue(true);
    expect(await refuseWhileSignInClosed(client("someone@example.com"))).toBeNull();
    expect(signOut).not.toHaveBeenCalled();
  });
});
