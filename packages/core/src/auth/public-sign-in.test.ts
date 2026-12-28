import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** PLATFORM-P1-21.1: only a saved, current "on" opens sign-in. */
const read = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock("../db/admin", () => ({
  createAdminClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ abortSignal: () => ({ maybeSingle: read }) }) }) }) }),
}));
const { isPublicSignInOpenNow } = await import("./public-sign-in");

const row = (over: object = {}) => ({ data: { enabled: true, effective_from: null, effective_to: null, ...over }, error: null });

beforeEach(() => {
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "k");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost");
  vi.spyOn(console, "error").mockImplementation(() => {});
  read.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("isPublicSignInOpenNow", () => {
  it.each([
    ["no row", { data: null, error: null }, false],
    ["off", row({ enabled: false }), false],
    ["on", row(), true],
    ["not started", row({ effective_from: "2999-01-01T00:00:00Z" }), false],
    ["over", row({ effective_to: "2020-01-01T00:00:00Z" }), false],
  ])("%s", async (_name, answer, expected) => {
    read.mockResolvedValue(answer);
    expect(await isPublicSignInOpenNow()).toBe(expected);
  });

  it("tries once more, then stays closed when it can't be read", async () => {
    const down = { data: null, error: { message: "down" } };
    read.mockResolvedValueOnce(down).mockResolvedValueOnce(row());
    expect(await isPublicSignInOpenNow()).toBe(true);
    read.mockResolvedValue(down);
    expect(await isPublicSignInOpenNow()).toBe(false);
  });
});
