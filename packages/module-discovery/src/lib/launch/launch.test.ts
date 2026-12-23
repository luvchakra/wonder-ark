/**
 * DISC-LAUNCH-P0-01.1: the guided flow only strings together what already exists. Pinned:
 * licence and permission come first; an AI draft is never approved without the person (or
 * the business's own setting); nothing here starts a campaign; no AI is asked to write to nobody.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  product: {} as Record<string, unknown>,
  products: [] as Record<string, unknown>[],
  icp: null as Record<string, unknown> | null,
  prospects: [] as Record<string, unknown>[],
  campaign: null as Record<string, unknown> | null,
  enrol: [{ prospectId: "c1" }] as unknown[],
  mode: "review",
  contact: { mailbox: null, siteName: null, reachable: true } as Record<string, unknown>,
}));
const f = vi.hoisted(() => ({
  requireModule: vi.fn(), requirePermission: vi.fn(), authorise: vi.fn(), understand: vi.fn(), generateIcp: vi.fn(), research: vi.fn(),
  createCampaign: vi.fn(), updateSettings: vi.fn(), write: vi.fn(), approveSuggestions: vi.fn(), fill: vi.fn(), firstSearch: vi.fn(),
  update: vi.fn(), approveIcp: vi.fn(), updateIcp: vi.fn(), audienceType: vi.fn(), createProduct: vi.fn(), updateProduct: vi.fn(), createProspect: vi.fn(), duplicate: vi.fn(),
}));
vi.mock("@cofounderai/core/licensing/queries", () => ({ requireModule: f.requireModule }));
vi.mock("@cofounderai/core/rbac/require-permission", () => ({ requirePermission: f.requirePermission }));
vi.mock("../../db/server", () => ({
  createClient: async () => ({
    from: (table: string) => ({
      update: (row: unknown) => {
        f.update(table, row);
        const chain = { eq: () => chain, is: () => chain, error: null };
        return chain;
      },
    }),
  }),
}));
vi.mock("../ai/generate-icp", () => ({ generateIcp: f.generateIcp }));
vi.mock("../ai/research-prospect", () => ({ researchProspect: f.research }));
vi.mock("../ai/understand-product", () => ({ understandProduct: f.understand }));
vi.mock("../ai-approval/queries", () => ({ getAiApprovalMode: async () => h.mode }));
vi.mock("../campaigns/campaigns", () => ({
  authoriseCampaigns: f.authorise,
  createCampaign: f.createCampaign,
  updateCampaignSettings: f.updateSettings,
  listCampaigns: async () => (h.campaign ? [h.campaign] : []),
  getCampaignDetail: async () => ({ campaign: h.campaign ?? { id: "new", status: "draft" }, steps: [{ id: "s1", position: 1 }], templates: [] }),
  previewAudience: async () => ({ enrol: h.enrol, leftOut: {}, segments: [] }),
}));
vi.mock("../campaigns/write-messages", () => ({ writeCampaignMessages: f.write }));
vi.mock("../data-sources/approval", () => ({ approveSuggestionsAndQueueEnrichment: f.approveSuggestions }));
vi.mock("../data-sources/contacts", () => ({ fillGeneralEmail: f.fill }));
vi.mock("../data-sources/enrichment", () => ({ runQueuedEnrichmentNow: vi.fn() }));
vi.mock("../data-sources/first-search", () => ({ runFirstSearch: f.firstSearch }));
vi.mock("../icp/mutations", () => ({ approveIcpProfile: f.approveIcp, updateIcpProfile: f.updateIcp }));
vi.mock("../icp/queries", () => ({ getIcpProfile: async () => h.icp }));
vi.mock("../offerings/audience-type", () => ({ setAudienceType: f.audienceType }));
vi.mock("../prospects/duplicates", () => ({ findDuplicateProspect: f.duplicate }));
vi.mock("../prospects/mutations", () => ({ createProspect: f.createProspect }));
vi.mock("../prospects/queries", () => ({ listProspects: async () => h.prospects }));
vi.mock("../tenancy/mutations", () => ({ createProduct: f.createProduct, updateProduct: f.updateProduct }));
vi.mock("../tenancy/queries", () => ({
  getBusiness: async () => ({ id: "b1", name: "Acme", website: "https://www.acme.com" }),
  getProduct: async () => h.product,
  getWorkspaceForProduct: async () => ({ id: "w1" }),
  listProducts: async () => h.products,
}));
vi.mock("./website-contact", () => ({ isPublicWebsite: async (url: string) => !url.includes("nowhere"), readWebsiteContact: async () => h.contact, readSiteName: async () => h.contact.siteName }));

const { addCompanyByWebsite, advanceLaunch, chooseCompanies, confirmLaunch, startFromWebsite, switchBuyers } = await import("./launch");

const icp = (over = {}) => ({
  id: "i1", name: "Shops", description: "Shops", status: "draft", industries: ["Retail"], geographies: ["India"], company_sizes: [], roles: [], pain_points: [],
  buying_signals: [], exclusions: [], revenue: [], business_model: [], technology: [], growth_stage: [], existing_tools: [], evidence: ["kept"], ...over,
});
const company = (id: string, over = {}) => ({ id, company_name: id, website: `https://${id}.com`, outcome: "open", status: "new", company_email: null, hasContactEmail: false, ...over });

beforeEach(() => {
  vi.clearAllMocks();
  for (const fn of [f.requireModule, f.requirePermission, f.authorise]) fn.mockResolvedValue(undefined);
  h.product = { id: "p1", business_id: "b1", name: "acme.com", website: "https://acme.com", product_profile: { description: "x" } };
  h.products = [];
  h.icp = icp();
  h.prospects = [];
  h.campaign = null;
  h.enrol = [{ prospectId: "c1" }];
  h.mode = "review";
  h.contact = { mailbox: null, siteName: null, reachable: true };
  f.createProduct.mockResolvedValue({ id: "p9" });
  f.createCampaign.mockResolvedValue("new");
  f.updateSettings.mockResolvedValue({ status: "saved" });
  f.write.mockResolvedValue({ status: "completed", written: ["general"], kept: [], failed: [], modelCalls: 1 });
  f.firstSearch.mockResolvedValue({ status: "searched", added: 4, sourceLabel: "Web", weekly: false });
  f.approveSuggestions.mockResolvedValue({ added: 1, duplicates: 0, prospects: [company("c1")], enrichmentQueuedFor: [] });
  f.duplicate.mockResolvedValue(null);
  f.createProspect.mockImplementation(async (_w: string, input: { companyName: string }) => company("c5", { company_name: input.companyName }));
});

describe("startFromWebsite", () => {
  it("checks the licence and permission before anything", async () => {
    f.requireModule.mockRejectedValueOnce(new Error("MODULE_NOT_LICENSED"));
    await expect(startFromWebsite("b1", "acme.com")).rejects.toThrow("MODULE_NOT_LICENSED");
    f.requirePermission.mockRejectedValueOnce(new Error("Not allowed"));
    await expect(startFromWebsite("b1", "acme.com")).rejects.toThrow("Not allowed");
    expect(f.createProduct).not.toHaveBeenCalled();
  });
  it("names the business's own site after the business, any other after what it calls itself, else its address", async () => {
    await startFromWebsite("b1", "acme.com");
    expect(f.createProduct).toHaveBeenCalledWith("b1", { name: "Acme", website: "https://acme.com" });
    await startFromWebsite("b1", "https://www.other.io/tools/");
    expect(f.createProduct).toHaveBeenLastCalledWith("b1", { name: "other.io", website: "https://www.other.io/tools" });
    h.contact = { mailbox: null, siteName: "Other Tools", reachable: true };
    await startFromWebsite("b1", "https://www.other.io/tools/");
    expect(f.createProduct).toHaveBeenLastCalledWith("b1", { name: "Other Tools", website: "https://www.other.io/tools" });
  });
  it("carries on with the offering a website already has", async () => {
    h.products = [{ id: "p3", status: "active", website: "http://www.acme.com/" }];
    expect(await startFromWebsite("b1", "acme.com")).toEqual({ status: "started", productId: "p3" });
    expect(f.createProduct).not.toHaveBeenCalled();
  });
  it("says so when the address isn't one, or can't be found", async () => {
    expect((await startFromWebsite("b1", "asdf")).status).toBe("refused");
    expect((await startFromWebsite("b1", "nowhere.example")).status).toBe("refused");
  });
});

describe("advanceLaunch", () => {
  it("does nothing for a member who may not", async () => {
    f.authorise.mockRejectedValueOnce(new Error("Not allowed"));
    h.product.product_profile = null;
    await expect(advanceLaunch("p1")).rejects.toThrow("Not allowed");
    expect(f.understand).not.toHaveBeenCalled();
  });
  it("reads the site, then drafts the customer, then stops for the person", async () => {
    h.product.product_profile = null;
    expect(await advanceLaunch("p1")).toEqual({ stage: "customer", more: true });
    h.product.product_profile = {};
    h.icp = null;
    expect(await advanceLaunch("p1")).toEqual({ stage: "confirm", more: false });
    h.icp = icp();
    expect(await advanceLaunch("p1")).toEqual({ stage: "confirm", more: false });
    expect(f.approveIcp).not.toHaveBeenCalled();
  });
  it("approves by itself only when the business chose that", async () => {
    h.mode = "auto";
    expect(await advanceLaunch("p1")).toEqual({ stage: "choose", more: false });
    expect(f.approveIcp).toHaveBeenCalledWith("i1");
  });
  it("writes a draft campaign to the chosen companies", async () => {
    h.icp = icp({ status: "approved" });
    h.prospects = [company("c1", { company_email: "info@c1.com" })];
    expect(await advanceLaunch("p1")).toEqual({ stage: "start", more: false });
    expect(f.updateSettings).toHaveBeenCalledWith("new", { audience: { onlyQualified: false }, autoEnroll: true });
    expect(f.write).toHaveBeenCalledWith("new");
  });
  it("asks no AI to write when nobody can be emailed", async () => {
    h.icp = icp({ status: "approved" });
    h.prospects = [company("c1")];
    h.enrol = [];
    await advanceLaunch("p1");
    expect(f.write).not.toHaveBeenCalled();
  });
  it("reports emails that could not be written, never as done", async () => {
    h.icp = icp({ status: "approved" });
    h.prospects = [company("c1")];
    f.write.mockResolvedValueOnce({ status: "completed", written: [], kept: [], failed: [{ segment: "general", reason: "Provider down" }], modelCalls: 1 });
    await expect(advanceLaunch("p1")).rejects.toThrow("Provider down");
  });
});

describe("who buys it (DISC-LAUNCH-P0-02.1)", () => {
  it("works an offering whose profile speaks only of consumers as one, unless a person has said", async () => {
    // The profile is stored by the reading, so the second read of the offering has it.
    f.understand.mockImplementation(async () => {
      h.product.product_profile = { description: "Meal kits for families" };
    });
    h.product.product_profile = null;
    await advanceLaunch("p1");
    expect(f.update).toHaveBeenCalledWith("products", { audience_type: "consumer" });
    f.update.mockClear();
    h.product = { ...h.product, product_profile: null, audience_type: "business", audience_confirmed_at: "2026-01-01" };
    await advanceLaunch("p1");
    expect(f.update).not.toHaveBeenCalled();
    f.understand.mockReset();
  });
  it("drafts an ideal user and stops for the person, even when approvals are automatic", async () => {
    h.mode = "auto";
    h.product.audience_type = "consumer";
    h.icp = null;
    expect(await advanceLaunch("p1")).toEqual({ stage: "confirm", more: false });
    expect(f.generateIcp).toHaveBeenCalledWith("p1");
    expect(f.approveIcp).not.toHaveBeenCalled();
  });
  it("switching saves the person's answer and drops the draft about the other buyer", async () => {
    await switchBuyers("p1", "consumer");
    expect(f.audienceType).toHaveBeenCalledWith("p1", "consumer");
    expect(f.update).toHaveBeenCalledWith("icp_profiles", { audience: null });
    f.authorise.mockRejectedValueOnce(new Error("Not allowed"));
    await expect(switchBuyers("p1", "business")).rejects.toThrow("Not allowed");
    expect(f.audienceType).toHaveBeenCalledTimes(1);
  });
});

describe("confirmLaunch", () => {
  it("approves an untouched profile without rewriting it, then searches for companies", async () => {
    const result = await confirmLaunch("p1", { name: "Acme", industries: "Retail", places: "India" });
    expect(f.updateIcp).not.toHaveBeenCalled();
    expect(f.updateProduct).toHaveBeenCalledWith("p1", { name: "Acme" });
    expect(f.approveIcp).toHaveBeenCalledWith("i1");
    expect(f.firstSearch.mock.calls[0]![2]).toBe("business");
    expect(result.status).toBe("searched");
  });
  it("saves what was corrected and keeps the rest", async () => {
    await confirmLaunch("p1", { name: "acme.com", industries: "Hotels, Cafes", places: "" });
    expect(f.updateIcp).toHaveBeenCalledWith("i1", expect.objectContaining({ industries: ["Hotels", "Cafes"], geographies: [], evidence: ["kept"] }));
  });
  it("keeps the approval and says why when the search can't run", async () => {
    f.firstSearch.mockRejectedValueOnce(new Error("Connect an AI provider"));
    expect(await confirmLaunch("p1", { name: "Acme", industries: "Retail", places: "India" })).toEqual({ status: "not_run", message: "Connect an AI provider" });
    expect(f.approveIcp).toHaveBeenCalled();
  });
  it("asks rather than guessing when no kind of company is named", async () => {
    await expect(confirmLaunch("p1", { name: "Acme", industries: " ", places: "" })).rejects.toThrow("kind of companies");
    expect(f.approveIcp).not.toHaveBeenCalled();
  });
});

describe("where to write to", () => {
  it("fills an empty general email from the company's own site, with its source", async () => {
    h.prospects = [company("c1"), company("c2", { company_email: "typed@c2.com" })];
    h.contact = { mailbox: { email: "info@c1.com", foundOn: "https://c1.com/contact" }, siteName: "C1", reachable: true };
    f.approveSuggestions.mockResolvedValueOnce({ added: 2, duplicates: 0, prospects: h.prospects, enrichmentQueuedFor: [] });
    await chooseCompanies("p1", ["s1", "s2"]);
    expect(f.fill).toHaveBeenCalledTimes(1);
    expect(f.fill).toHaveBeenCalledWith(expect.objectContaining({ id: "c1" }), expect.objectContaining({ email: "info@c1.com", source: expect.objectContaining({ url: "https://c1.com/contact" }) }));
  });
  it("refuses the person's own website as a company to sell to", async () => {
    h.icp = icp({ status: "approved" });
    for (const url of ["acme.com", "https://www.acme.com/about"]) expect(await addCompanyByWebsite("p1", url)).toMatchObject({ status: "refused", message: expect.stringMatching(/your own website/) });
    expect(f.createProspect).not.toHaveBeenCalled();
  });
  it("adds and researches a company from its website, and keeps it when research fails", async () => {
    h.contact = { mailbox: null, siteName: "Beta", reachable: true };
    f.research.mockRejectedValueOnce(new Error("No credits"));
    expect(await addCompanyByWebsite("p1", "beta.com")).toMatchObject({ status: "added", name: "Beta", hasEmail: false, researchError: "No credits" });
    f.duplicate.mockResolvedValueOnce({ id: "c5", company_name: "Beta" });
    expect((await addCompanyByWebsite("p1", "beta.com")).status).toBe("already_here");
    expect(f.createProspect).toHaveBeenCalledTimes(1);
  });
});
