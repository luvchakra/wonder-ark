/**
 * DISC-LAUNCH-P0-02.1: the consumer flow only strings together what exists. Pinned: licence
 * and permission first; the sign-up page opens only on the person's press; a failed search or
 * draft never undoes what the person did; nothing is posted or sent.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ product: {} as Record<string, unknown>, icp: null as Record<string, unknown> | null, page: null as Record<string, unknown> | null, posts: [] as unknown[], places: [] as Record<string, unknown>[] }));
const f = vi.hoisted(() => ({
  authorise: vi.fn(), generateIcp: vi.fn(), savePage: vi.fn(), draft: vi.fn(), approve: vi.fn(), search: vi.fn(), approveIcp: vi.fn(), updateIcp: vi.fn(), audienceType: vi.fn(), updateProduct: vi.fn(), writePosts: vi.fn(),
}));
vi.mock("@cofounderai/core/email/platform-mailer", () => ({ platformSender: async () => null }));
vi.mock("../../db/server", () => ({ createClient: vi.fn() }));
vi.mock("../ai/generate-icp", () => ({ generateIcp: f.generateIcp }));
vi.mock("../audience/leads", () => ({ listLeads: async () => [] }));
vi.mock("../audience/pages", () => ({ getSignupPage: async () => h.page, saveSignupPage: f.savePage }));
vi.mock("../campaigns/campaigns", () => ({ authoriseCampaigns: f.authorise }));
vi.mock("../campaigns/mailbox", () => ({ getSenderMailbox: async () => null }));
vi.mock("../channels/drafts", () => ({ generateChannelDraft: f.draft }));
vi.mock("../data-sources/approval", () => ({ approveSuggestionsAndQueueEnrichment: f.approve }));
vi.mock("../data-sources/first-search", () => ({ runFirstSearch: f.search }));
vi.mock("../icp/mutations", () => ({ approveIcpProfile: f.approveIcp, updateIcpProfile: f.updateIcp }));
vi.mock("../icp/queries", () => ({ getIcpProfile: async () => h.icp }));
vi.mock("../offerings/audience-type", () => ({ setAudienceType: f.audienceType }));
vi.mock("../prospects/queries", () => ({ listProspects: async () => h.places }));
vi.mock("../tenancy/mutations", () => ({ updateProduct: f.updateProduct }));
vi.mock("../tenancy/queries", () => ({ getBusiness: async () => ({ name: "Acme" }), getProduct: async () => h.product, getWorkspaceForProduct: async () => ({ id: "w1" }) }));
vi.mock("./posts", () => ({ listLaunchPosts: async () => h.posts, writeLaunchPosts: f.writePosts }));

const { advancePeople, choosePlaces, confirmPeople, draftFor, findPlaces, writePlace } = await import("./people");

const input = { name: "Meal Box", line: "Fresh meals", interests: "cooking; parenting", places: "Pune" };
const place = (id: string, over = {}) => ({ id, kind: "channel", company_name: id, source_ref: null, channel_type: "community", outcome: "open", status: "new", ...over });

beforeEach(() => {
  vi.clearAllMocks();
  f.authorise.mockResolvedValue(undefined);
  h.product = { id: "p1", business_id: "b1", name: "Meal Box", audience_type: "consumer", audience_confirmed_at: null, product_profile: { description: "x" } };
  h.icp = {
    id: "i1", status: "draft", name: "Parents", description: "Busy parents", industries: [], geographies: ["Pune"], company_sizes: [], roles: [], pain_points: [], buying_signals: [], exclusions: [],
    revenue: [], business_model: [], technology: [], growth_stage: [], existing_tools: [], evidence: ["kept"], audience: { who: "Parents", interests: ["cooking", "parenting"], goals: ["Eat well"] },
  };
  h.page = null;
  h.posts = [];
  h.places = [];
  f.search.mockResolvedValue({ status: "searched", added: 2, sourceLabel: "WorksLake", weekly: false });
  f.draft.mockResolvedValue({ status: "completed", variant: "post", id: "c1" });
});

describe("advancePeople", () => {
  it("does nothing without the licence or permission, or for an offering sold to companies", async () => {
    f.authorise.mockRejectedValueOnce(new Error("MODULE_NOT_LICENSED"));
    await expect(advancePeople("p1")).rejects.toThrow("MODULE_NOT_LICENSED");
    h.product.audience_type = "business";
    await expect(advancePeople("p1")).rejects.toThrow("sold to companies");
    expect(f.generateIcp).not.toHaveBeenCalled();
  });
  it("drafts the ideal user, stops for the person, and writes posts once the page is open", async () => {
    h.icp!.audience = null;
    expect(await advancePeople("p1")).toEqual({ stage: "confirm", more: false });
    h.icp!.audience = { who: "Parents" };
    expect(await advancePeople("p1")).toEqual({ stage: "confirm", more: false });
    expect(f.savePage).not.toHaveBeenCalled();
    h.icp!.status = "approved";
    h.page = { enabled: true, value_line: "Fresh meals" };
    expect(await advancePeople("p1")).toEqual({ stage: "share", more: false });
    expect(f.writePosts).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: "w1", businessName: "Acme", signupLine: "Fresh meals" }));
  });
  it("never redrafts an approved company profile", async () => {
    h.product.audience_type = "both";
    h.icp = { ...h.icp!, status: "approved", audience: null };
    await expect(advancePeople("p1")).rejects.toThrow("Ideal user");
    expect(f.generateIcp).not.toHaveBeenCalled();
  });
});

describe("confirmPeople", () => {
  it("opens the page with the person's line, approves and searches, leaving an untouched profile alone", async () => {
    await confirmPeople("p1", input);
    expect(f.updateIcp).not.toHaveBeenCalled();
    expect(f.savePage).toHaveBeenCalledWith("w1", expect.objectContaining({ enabled: true, valueLine: "Fresh meals", questions: [] }));
    expect(f.approveIcp).toHaveBeenCalledWith("i1");
    expect(f.audienceType).toHaveBeenCalledWith("p1", "consumer");
    expect(f.search.mock.calls[0]![2]).toBe("consumer");
  });
  it("saves a correction and keeps the rest of the ideal user and the page's own questions", async () => {
    h.page = { enabled: false, questions: ["How many are you?"], consent_text: "I agree" };
    await confirmPeople("p1", { ...input, interests: "baking" });
    expect(f.updateIcp).toHaveBeenCalledWith("i1", expect.objectContaining({ evidence: ["kept"], audience: expect.objectContaining({ who: "Parents", goals: ["Eat well"], interests: ["baking"] }) }));
    expect(f.savePage).toHaveBeenCalledWith("w1", expect.objectContaining({ questions: ["How many are you?"], consentText: "I agree" }));
  });
  it("stands when the search for places can't run", async () => {
    f.search.mockRejectedValueOnce(new Error("Unavailable"));
    await confirmPeople("p1", input);
    expect(f.approveIcp).toHaveBeenCalled();
    f.search.mockResolvedValueOnce({ status: "not_run", message: "Needs setup" });
    expect(await findPlaces("p1")).toEqual({ status: "not_run", message: "Needs setup" });
  });
  it("asks for a line rather than opening an empty page", async () => {
    await expect(confirmPeople("p1", { ...input, line: " " })).rejects.toThrow("one line");
    expect(f.savePage).not.toHaveBeenCalled();
  });
});

describe("places", () => {
  it("messages an owner where one can be reached, posts where members post, else emails", () => {
    expect(draftFor({ source_ref: "https://www.instagram.com/x", channel_type: "community" })).toBe("dm");
    expect(draftFor({ source_ref: "https://forum.test", channel_type: "forum" })).toBe("post");
    expect(draftFor({ source_ref: "https://pod.test", channel_type: "podcast" })).toBe("pitch");
  });
  it("writes for each chosen place, and keeps one whose draft failed", async () => {
    f.approve.mockResolvedValueOnce({ added: 2, duplicates: 0, prospects: [place("a"), place("b")], enrichmentQueuedFor: [] });
    f.draft.mockRejectedValueOnce(new Error("Provider down"));
    expect(await choosePlaces("p1", ["s1", "s2"])).toEqual({ added: 2, written: 1 });
    await expect(choosePlaces("p1", Array.from({ length: 11 }, String))).rejects.toThrow("up to 10");
  });
  it("writes only for a place on this offering's own list", async () => {
    h.places = [place("a")];
    await expect(writePlace("p1", "elsewhere")).rejects.toThrow("no longer on your list");
    expect(f.draft).not.toHaveBeenCalled();
    f.draft.mockResolvedValueOnce({ status: "failed", message: "The draft contained a link" });
    await expect(writePlace("p1", "a")).rejects.toThrow("contained a link");
  });
});
