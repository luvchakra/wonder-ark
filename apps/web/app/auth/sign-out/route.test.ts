/** Log Out as a plain form post (ARK-44): it must keep working on a page from an older build. */
import { expect, it, vi } from "vitest";

const { signOut } = vi.hoisted(() => ({ signOut: vi.fn() }));
vi.mock("@cofounderai/core/db/server", () => ({ createClient: async () => ({ auth: { signOut } }) }));
const route = await import("./route");

it.each([null, { message: "network" }])("ends only this browser's session and goes to sign-in (provider error: %o)", async (error) => {
  signOut.mockReset().mockResolvedValue({ error });
  const response = await route.POST();
  expect(signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe("/login");
});

it("can't be triggered by a link", () => {
  expect(route).not.toHaveProperty("GET");
});
