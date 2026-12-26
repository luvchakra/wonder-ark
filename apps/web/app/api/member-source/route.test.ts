import { beforeEach, describe, expect, it, vi } from "vitest";

/** ARK-84: only about the signed-in person, whatever the request says. */
const { getUser, recordMemberSource } = vi.hoisted(() => ({ getUser: vi.fn(), recordMemberSource: vi.fn() }));
vi.mock("@cofounderai/core/db/server", () => ({ createClient: async () => ({ auth: { getUser } }) }));
vi.mock("@cofounderai/core/privacy/member-source-record", () => ({ recordMemberSource }));
const { POST } = await import("./route");

const post = (body: string, type = "application/json") => POST(new Request("https://ark.example/api/member-source", { method: "POST", headers: { "content-type": type }, body }));

beforeEach(() => {
  vi.clearAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: "me" } } });
  recordMemberSource.mockResolvedValue(true);
});

describe("POST /api/member-source", () => {
  it("saves for the signed-in person", async () => {
    expect((await post('{"source":"x","user_id":"someone-else"}')).status).toBe(204);
    expect(recordMemberSource).toHaveBeenCalledWith("me", { source: "x", user_id: "someone-else" });
  });

  it("refuses signed-out visitors and posts another website could make", async () => {
    expect((await post("{}", "text/plain")).status).toBe(415);
    getUser.mockResolvedValue({ data: { user: null } });
    expect((await post("{}")).status).toBe(401);
    expect(recordMemberSource).not.toHaveBeenCalled();
  });

  it("says so when it wasn't saved, so the tab keeps it for the next page", async () => {
    recordMemberSource.mockResolvedValue(false);
    expect((await post("not json")).status).toBe(503);
  });
});
