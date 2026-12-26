import { afterEach, describe, expect, it, vi } from "vitest";

const limit = vi.fn();
vi.mock("@cofounderai/core/db/admin", () => ({
  createAdminClient: () => ({ from: () => ({ select: () => ({ limit }) }) }),
}));

import { GET } from "./route";
import { GET as version } from "../version/route";

afterEach(() => vi.unstubAllEnvs());

describe("ARK-01: what the release pipeline asks a site", () => {
  it("is healthy only when the database gave a row", async () => {
    limit.mockResolvedValueOnce({ data: [{ key: "crm" }], error: null });
    const res = await GET();
    expect([res.status, await res.json()]).toEqual([200, { database: "ok" }]);
  });

  it("says unavailable, and nothing about why, when the read is refused, empty or throws", async () => {
    limit.mockResolvedValueOnce({ data: null, error: { message: "secret detail" } });
    limit.mockResolvedValueOnce({ data: [], error: null });
    limit.mockRejectedValueOnce(new Error("secret detail"));
    for (let i = 0; i < 3; i++) {
      const res = await GET();
      expect([res.status, await res.json()]).toEqual([503, { database: "unavailable" }]);
    }
  });

  it("answers with the first 12 characters of the commit, never cached", async () => {
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "0123456789abcdef0123");
    const res = version();
    expect(await res.json()).toEqual({ version: "0123456789ab" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
