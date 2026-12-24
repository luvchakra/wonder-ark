/** DISC-AUTO-P0-02.1: the first search uses only what the person approved. */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./find", () => ({ runFind: vi.fn() }));
vi.mock("./index", () => ({ listDataSources: vi.fn() }));
vi.mock("./saved-searches", () => ({ saveWeeklySearch: vi.fn() }));

const { defaultSource, firstSearchQuery, runFirstSearch } = await import("./first-search");
const { runFind } = await import("./find");
const { listDataSources } = await import("./index");
const { saveWeeklySearch } = await import("./saved-searches");

const icp = { status: "approved" as const, industries: ["Bakeries", "Cafes"], geographies: ["Pune", "Mumbai"], audience: null };
const source = (id: string, extra: Record<string, unknown> = {}) => ({ id, label: id, action: "search", origin: "gateway", kinds: ["business"], status: "active", paid: false, ...extra });

describe("firstSearchQuery", () => {
  it("searches the approved industries and places for companies", () => {
    expect(firstSearchQuery(icp, "business")).toEqual({ target: "companies", what: "Bakeries, Cafes", where: "Pune; Mumbai" });
  });
  it("searches the Ideal user's interests for channels, for an offering sold to consumers", () => {
    const audience = { ideal_user: { interests: ["home organising"], online_places: ["Instagram"], offline_places: [] } };
    expect(firstSearchQuery({ ...icp, audience } as never, "consumer").target).toBe("channels");
  });
});

describe("defaultSource", () => {
  it("prefers a free WorksLake search over a paid one and skips inactive ones", () => {
    const picked = defaultSource([source("paid", { paid: true }), source("off", { status: "needs_setup" }), source("free")] as never, "companies");
    expect(picked?.id).toBe("free");
  });
});

afterEach(() => void vi.mocked(runFind).mockReset());

const none = { alreadyProspect: 0, alreadyInReview: 0, icp: 0, icpReasons: [], unreadable: 0 };

describe("when the directory lists nobody (DISC-LAUNCH-P0-01.1)", () => {
  const web = source("web_search", { origin: "builtin" });
  const found = (added: number, over = {}) => ({ status: "completed", added, sourceLabel: "x", skipped: { ...none, ...over } }) as never;
  const run = async (first: unknown, sources: unknown[], audienceType: "business" | "consumer" = "business") => {
    vi.mocked(runFind).mockReset().mockResolvedValueOnce(first as never).mockResolvedValueOnce(found(4));
    vi.mocked(listDataSources).mockResolvedValue({ sources } as never);
    const audience = { ideal_user: { who: "Parents", interests: ["home organising"] }, who: "Parents", interests: ["home organising"] };
    const result = await runFirstSearch("w1", { ...icp, audience } as never, audienceType);
    return { result, asked: vi.mocked(runFind).mock.calls.map((call) => call[1].sourceId) };
  };

  it("searches the web once, for the same companies and places, and keeps the free weekly search", async () => {
    vi.mocked(saveWeeklySearch).mockResolvedValue({ status: "saved" });
    const { result, asked } = await run({ ...(found(0) as object), weekly: { sourceId: "free" } }, [source("free"), web]);
    expect(asked).toEqual(["free", "web_search"]);
    expect(vi.mocked(runFind).mock.calls[1]![1]).toMatchObject({ what: "Bakeries, Cafes", where: "Pune; Mumbai" });
    expect(result).toMatchObject({ status: "searched", added: 4, weekly: true });
    expect(saveWeeklySearch).toHaveBeenLastCalledWith("w1", { sourceId: "free" }, { replace: false });
  });
  it("also does when the directory is down", async () => {
    expect((await run({ status: "failed", reason: "unavailable", message: "Unavailable." }, [source("free"), web])).result).toMatchObject({ added: 4 });
  });
  it("spends nothing on it when there were results, some are already waiting, or it isn't available", async () => {
    expect((await run(found(2), [source("free"), web])).asked).toEqual(["free"]);
    expect((await run(found(0, { alreadyInReview: 3 }), [source("free"), web])).asked).toEqual(["free"]);
    expect((await run(found(0), [source("free"), { ...web, status: "needs_setup" }])).asked).toEqual(["free"]);
    expect((await run(found(0), [web])).asked).toEqual(["web_search"]);
  });
  it("never looks for consumers on the web", async () => {
    expect((await run(found(0), [source("free", { kinds: ["business", "channel"] }), web], "consumer")).asked).toEqual(["free"]);
  });
});

describe("runFirstSearch", () => {
  it("doesn't search, and says why, when the ideal customer names nothing to search for", async () => {
    const result = await runFirstSearch("w1", { ...icp, industries: [] }, "business");
    expect(result).toMatchObject({ status: "not_run" });
    expect(runFind).not.toHaveBeenCalled();
  });

  it("runs the search, saves it weekly when it may be, and reports what was added", async () => {
    vi.mocked(listDataSources).mockResolvedValue({ sources: [source("free")] } as never);
    vi.mocked(runFind).mockResolvedValue({ status: "completed", added: 5, sourceLabel: "WorksLake", weekly: { sourceId: "free", what: "Bakeries, Cafes", where: "Pune; Mumbai" } } as never);
    vi.mocked(saveWeeklySearch).mockResolvedValue({ status: "saved" });
    expect(await runFirstSearch("w1", icp, "business")).toEqual({ status: "searched", added: 5, sourceLabel: "WorksLake", weekly: true });
    expect(saveWeeklySearch).toHaveBeenCalledWith("w1", expect.objectContaining({ sourceId: "free" }), { replace: false });
  });

  it("reports a failed search as not run, in the search's own words", async () => {
    vi.mocked(listDataSources).mockResolvedValue({ sources: [source("free")] } as never);
    vi.mocked(runFind).mockResolvedValue({ status: "failed", reason: "unavailable", message: "WorksLake: Unavailable." });
    expect(await runFirstSearch("w1", icp, "business")).toEqual({ status: "not_run", message: "WorksLake: Unavailable." });
  });
});
