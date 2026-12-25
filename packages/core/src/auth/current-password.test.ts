import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ createClient: vi.fn(), signInWithPassword: vi.fn(), signOut: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: h.createClient }));
const { isCurrentPassword } = await import("./current-password");

beforeEach(() => {
  vi.clearAllMocks();
  h.createClient.mockReturnValue({ auth: { signInWithPassword: h.signInWithPassword, signOut: h.signOut } });
});

describe("isCurrentPassword (ARK-45)", () => {
  it("accepts the right password, and closes only the session the check opened", async () => {
    h.signInWithPassword.mockResolvedValue({ error: null });
    expect(await isCurrentPassword("a@b.com", "right")).toEqual({ matches: true });
    expect(h.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(h.createClient.mock.calls[0]![2].auth.persistSession).toBe(false);
  });

  it("refuses a wrong password", async () => {
    h.signInWithPassword.mockResolvedValue({ error: { code: "invalid_credentials", message: "Invalid login credentials" } });
    expect(await isCurrentPassword("a@b.com", "wrong")).toEqual({ matches: false });
  });

  it("reports a rate limit or outage as an error, never as a match or a wrong password", async () => {
    h.signInWithPassword.mockResolvedValue({ error: { code: "over_request_rate_limit", message: "Request rate limit reached" } });
    expect(await isCurrentPassword("a@b.com", "right")).toEqual({ error: "Request rate limit reached" });
  });
});
