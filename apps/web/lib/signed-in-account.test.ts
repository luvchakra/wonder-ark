import { beforeEach, describe, expect, it, vi } from "vitest";

const { getCurrentAccount } = vi.hoisted(() => ({ getCurrentAccount: vi.fn() }));
vi.mock("@cofounderai/module-discovery/lib/tenancy/queries", () => ({ getCurrentAccount }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT ${path}`);
  },
}));

const { requireSignedInAccount } = await import("./signed-in-account");

const session = (claims: object | null) =>
  ({ auth: { getClaims: async () => ({ data: claims ? { claims } : null }) } }) as never;

beforeEach(() => {
  getCurrentAccount.mockReset();
});

describe("requireSignedInAccount", () => {
  it("sends a signed-out visitor to sign-in without touching the database", async () => {
    getCurrentAccount.mockRejectedValue(new Error("permission denied for schema core"));

    await expect(requireSignedInAccount(session(null))).rejects.toThrow("REDIRECT /login");
    expect(getCurrentAccount).not.toHaveBeenCalled();
  });

  it("returns the signed-in user and their account", async () => {
    getCurrentAccount.mockResolvedValue({ id: "acc-1" });

    await expect(requireSignedInAccount(session({ sub: "u1" }))).resolves.toEqual({
      user: { sub: "u1" },
      account: { id: "acc-1" },
    });
  });
});
