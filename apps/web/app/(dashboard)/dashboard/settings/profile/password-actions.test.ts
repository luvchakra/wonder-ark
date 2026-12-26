/** ARK-45: changing the password while signed in. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  getUser: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  isCurrentPassword: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@cofounderai/core/auth/delete-account", () => ({ deleteAccount: vi.fn(), cleanUpDeletedAccount: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ origin: "https://app.example.com" }) }));
vi.mock("@cofounderai/core/auth/current-password", () => ({ isCurrentPassword: h.isCurrentPassword }));
vi.mock("@cofounderai/core/db/server", () => ({ createClient: async () => ({ auth: h }) }));

const { changePasswordAction, emailPasswordLinkAction } = await import("./actions");

function form(fields: Record<string, string> = {}) {
  const data = new FormData();
  const all = { currentPassword: "old-password", password: "new-password", confirmPassword: "new-password", ...fields };
  for (const [key, value] of Object.entries(all)) data.append(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.getUser.mockResolvedValue({ data: { user: { email: "me@example.com" } } });
  h.isCurrentPassword.mockResolvedValue({ matches: true });
  h.updateUser.mockResolvedValue({ error: null });
  h.signOut.mockResolvedValue({ error: null });
  h.resetPasswordForEmail.mockResolvedValue({ error: null });
});

describe("changePasswordAction", () => {
  it("changes the password and signs out the other devices only", async () => {
    expect(await changePasswordAction(null, form())).toEqual({ success: "Password changed. Your other devices are signed out." });
    expect(h.isCurrentPassword).toHaveBeenCalledWith("me@example.com", "old-password");
    expect(h.updateUser).toHaveBeenCalledWith({ password: "new-password" });
    expect(h.signOut).toHaveBeenCalledWith({ scope: "others" });
  });

  it.each([
    [{ currentPassword: "" }, "Enter your current password."],
    [{ password: "short", confirmPassword: "short" }, "Password must be at least 8 characters."],
    [{ confirmPassword: "different-one" }, "Passwords do not match."],
  ])("refuses %o before asking Supabase", async (fields, error) => {
    expect(await changePasswordAction(null, form(fields))).toEqual({ error });
    expect(h.isCurrentPassword).not.toHaveBeenCalled();
    expect(h.updateUser).not.toHaveBeenCalled();
  });

  it("changes nothing when the current password is wrong, can't be checked, or nobody is signed in", async () => {
    h.isCurrentPassword.mockResolvedValueOnce({ matches: false });
    expect(await changePasswordAction(null, form())).toEqual({ error: "That isn't your current password." });
    h.isCurrentPassword.mockResolvedValueOnce({ error: "Request rate limit reached" });
    expect(await changePasswordAction(null, form())).toEqual({ error: "Request rate limit reached" });
    h.getUser.mockResolvedValueOnce({ data: { user: null } });
    expect(await changePasswordAction(null, form())).toEqual({ error: "Not authenticated." });
    expect(h.updateUser).not.toHaveBeenCalled();
    expect(h.signOut).not.toHaveBeenCalled();
  });

  it("says so when the change is refused, and signs nobody out", async () => {
    h.updateUser.mockResolvedValue({ error: { message: "New password should be different from the old password." } });
    expect(await changePasswordAction(null, form())).toEqual({ error: "New password should be different from the old password." });
    h.updateUser.mockResolvedValue({ error: { code: "insufficient_aal", message: "AAL2 session is required" } });
    expect(await changePasswordAction(null, form())).toEqual({ error: expect.stringContaining("second sign-in step") });
    expect(h.signOut).not.toHaveBeenCalled();
  });

  it("doesn't claim the other devices are signed out when that failed", async () => {
    h.signOut.mockResolvedValue({ error: { message: "timeout" } });
    expect(await changePasswordAction(null, form())).toEqual({
      success: "Password changed, but your other devices may still be signed in.",
    });
  });
});

describe("emailPasswordLinkAction", () => {
  it("sends the link to the signed-in person's own address", async () => {
    expect(await emailPasswordLinkAction()).toEqual({ success: expect.stringContaining("me@example.com") });
    expect(h.resetPasswordForEmail).toHaveBeenCalledWith("me@example.com", {
      redirectTo: "https://app.example.com/auth/callback?next=/reset-password",
    });
  });

  it("reports a failed request, and sends nothing when signed out", async () => {
    h.resetPasswordForEmail.mockResolvedValueOnce({ error: { message: "Email rate limit exceeded" } });
    expect(await emailPasswordLinkAction()).toEqual({ error: "Email rate limit exceeded" });
    h.getUser.mockResolvedValueOnce({ data: { user: null } });
    expect(await emailPasswordLinkAction()).toEqual({ error: "Not authenticated." });
    expect(h.resetPasswordForEmail).toHaveBeenCalledOnce();
  });
});
