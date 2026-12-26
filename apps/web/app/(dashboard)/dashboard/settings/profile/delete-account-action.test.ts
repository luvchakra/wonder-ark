/** ARK-43: deleting your own account asks who you are before anything is touched. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  getUser: vi.fn(),
  signOut: vi.fn(),
  isCurrentPassword: vi.fn(),
  deleteAccount: vi.fn(),
  cleanUp: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/server", () => ({ after: (work: () => unknown) => work() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
  unstable_rethrow: vi.fn(),
}));
vi.mock("@cofounderai/core/auth/current-password", () => ({ isCurrentPassword: h.isCurrentPassword }));
vi.mock("@cofounderai/core/auth/delete-account", () => ({ deleteAccount: h.deleteAccount, cleanUpDeletedAccount: h.cleanUp }));
vi.mock("@cofounderai/core/db/server", () => ({ createClient: async () => ({ auth: h }) }));

const { deleteAccountAction } = await import("./actions");

const form = (fields: Record<string, string> = {}) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.append(key, value);
  return data;
};
const withProvider = (provider: string) =>
  h.getUser.mockResolvedValue({ data: { user: { id: "u1", email: "me@example.com", identities: [{ provider }] } } });

beforeEach(() => {
  vi.clearAllMocks();
  withProvider("email");
  h.isCurrentPassword.mockResolvedValue({ matches: true });
  h.deleteAccount.mockResolvedValue({ ok: true, plan: [] });
});

describe("deleteAccountAction", () => {
  it("deletes the signed-in person's own account, whatever the form says, then signs this browser out", async () => {
    await expect(deleteAccountAction(null, form({ deletePassword: "right-one", id: "someone-else" }))).rejects.toThrow("redirect:/login?deleted=1");
    expect(h.isCurrentPassword).toHaveBeenCalledWith("me@example.com", "right-one");
    expect(h.deleteAccount).toHaveBeenCalledWith({ id: "u1", email: "me@example.com" });
    expect(h.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(h.cleanUp).toHaveBeenCalledWith({ id: "u1", email: "me@example.com", plan: [] });
  });

  it("deletes nothing without the right password, or when nobody is signed in", async () => {
    expect(await deleteAccountAction(null, form())).toEqual({ error: "Enter your password." });
    h.isCurrentPassword.mockResolvedValueOnce({ matches: false });
    expect(await deleteAccountAction(null, form({ deletePassword: "wrong" }))).toEqual({ error: "That isn't your password." });
    h.isCurrentPassword.mockResolvedValueOnce({ error: "Request rate limit reached" });
    expect(await deleteAccountAction(null, form({ deletePassword: "x" }))).toEqual({ error: "Request rate limit reached" });
    h.getUser.mockResolvedValueOnce({ data: { user: null } });
    expect(await deleteAccountAction(null, form({ deletePassword: "x" }))).toEqual({ error: "Not authenticated." });
    expect(h.deleteAccount).not.toHaveBeenCalled();
  });

  it("asks someone who signs in with Google to type their address", async () => {
    withProvider("google");
    expect(await deleteAccountAction(null, form({ deleteEmail: "you@example.com" }))).toEqual({ error: "Type your email address exactly as shown." });
    expect(h.deleteAccount).not.toHaveBeenCalled();
    await expect(deleteAccountAction(null, form({ deleteEmail: " Me@Example.com " }))).rejects.toThrow("redirect:/login?deleted=1");
  });

  it("keeps the person signed in and sends no email when the account wasn't deleted", async () => {
    h.deleteAccount.mockResolvedValue({ ok: false, error: "Transfer ownership first." });
    expect(await deleteAccountAction(null, form({ deletePassword: "right-one" }))).toEqual({ error: "Transfer ownership first." });
    expect(h.signOut).not.toHaveBeenCalled();
    expect(h.cleanUp).not.toHaveBeenCalled();
  });
});
