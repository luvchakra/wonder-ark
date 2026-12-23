import { requireModule } from "@cofounderai/core/licensing/queries";
import { requirePermission } from "@cofounderai/core/rbac/require-permission";
import { createClient } from "../../db/server";
import { generateIcp } from "../ai/generate-icp";
import { researchProspect } from "../ai/research-prospect";
import { understandProduct } from "../ai/understand-product";
import { getAiApprovalMode } from "../ai-approval/queries";
import {
  authoriseCampaigns,
  createCampaign,
  getCampaignDetail,
  listCampaigns,
  previewAudience,
  updateCampaignSettings,
  type AudiencePreview,
  type CampaignDetail,
} from "../campaigns/campaigns";
import { GENERAL_SEGMENT } from "../campaigns/types";
import { writeCampaignMessages } from "../campaigns/write-messages";
import { approveSuggestionsAndQueueEnrichment } from "../data-sources/approval";
import { fillGeneralEmail } from "../data-sources/contacts";
import { runQueuedEnrichmentNow } from "../data-sources/enrichment";
import { runFirstSearch, type FirstSearchResult } from "../data-sources/first-search";
import { audienceTypeOf, readIdealUser, suggestAudienceType, type AudienceType } from "../icp/audience";
import { approveIcpProfile, updateIcpProfile } from "../icp/mutations";
import { getIcpProfile } from "../icp/queries";
import type { IcpProfile } from "../icp/types";
import { setAudienceType } from "../offerings/audience-type";
import { findDuplicateProspect } from "../prospects/duplicates";
import { createProspect } from "../prospects/mutations";
import { listProspects } from "../prospects/queries";
import { createProduct, updateProduct } from "../tenancy/mutations";
import { getBusiness, getProduct, getWorkspaceForProduct, listProducts } from "../tenancy/queries";
import type { Product, Workspace } from "../tenancy/types";
import { normalizeWebsiteUrl } from "../website-onboarding/url";
import { editedList, launchStage, type LaunchStage } from "./stage";
import { isPublicWebsite, readSiteName, readWebsiteContact } from "./website-contact";

/**
 * DISC-LAUNCH-P0-01.1: from a website address to a running campaign, as one short flow
 * (owner, 2026-12-23: "it just takes a website address ... make it seamless and very simple").
 *
 * It adds no second way to do anything: reading the site, drafting and approving the ideal
 * customer, searching, approving companies, writing and sending all go through the functions
 * the offering's own pages use, with their usage limits, licence and permission checks. What
 * is new is the order, and that the steps needing nobody run by themselves.
 *
 * The person decides four things, and nothing passes them without a press: that the profile
 * is right (unless the business chose "Approve automatically"), which companies to write to,
 * which mailbox to send from, and that the campaign starts, after reading the real emails.
 */

const hostOf = (url: string): string | null => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
};
const addressKey = (url: string | null | undefined): string | null => {
  const normal = url ? normalizeWebsiteUrl(url) : null;
  return normal?.ok ? normal.url.replace(/^https?:\/\/(www\.)?/, "") : null;
};

export type StartOutcome = { status: "started"; productId: string } | { status: "refused"; message: string };

/** The box: finds the offering this website already has, or adds one named after the business
 * (when it is the business's own site), what the site calls itself, or the address. The person can rename it next. */
export async function startFromWebsite(businessId: string, rawUrl: string): Promise<StartOutcome> {
  await requireModule(businessId, "discovery");
  await requirePermission(businessId, "discovery.manage");
  const normal = normalizeWebsiteUrl(rawUrl);
  if (!normal.ok) return { status: "refused", message: normal.error };
  if (!(await isPublicWebsite(normal.url))) return { status: "refused", message: "We couldn't find that website. Check the address and try again." };

  const existing = (await listProducts(businessId)).find((product) => product.status !== "archived" && addressKey(product.website) === addressKey(normal.url));
  if (existing) return { status: "started", productId: existing.id };

  const business = await getBusiness(businessId);
  if (!business) return { status: "refused", message: "Business not found." };
  const host = hostOf(normal.url)!;
  const ownSite = business.website ? normalizeWebsiteUrl(business.website) : null;
  const isOwnSite = ownSite?.ok === true && hostOf(ownSite.url) === host;
  const product = await createProduct(businessId, { name: isOwnSite ? business.name : ((await readSiteName(normal.url)) ?? host), website: normal.url });
  return { status: "started", productId: product.id };
}

export type LaunchState = {
  product: Product;
  workspace: Workspace;
  icp: IcpProfile | null;
  campaign: CampaignDetail | null;
  audience: AudiencePreview | null;
  /** Companies the person approved that are still open. */
  approved: { id: string; name: string; hasEmail: boolean }[];
  stage: LaunchStage;
};

export async function loadLaunch(productId: string): Promise<LaunchState | null> {
  const product = await getProduct(productId);
  const workspace = product ? await getWorkspaceForProduct(product.id) : null;
  if (!product || !workspace) return null;
  const [icp, prospects, campaigns] = await Promise.all([
    getIcpProfile(workspace.id),
    listProspects(workspace.id, { shortlisted: true, kind: "company" }),
    listCampaigns(workspace.id),
  ]);
  const campaign = campaigns[0] ? await getCampaignDetail(campaigns[0].id) : null;
  const audience = campaign?.campaign.status === "draft" ? await previewAudience(campaign.campaign) : null;
  const written = Boolean(
    campaign?.steps.length && campaign.steps.every((step) => campaign.templates.some((t) => t.step_id === step.id && t.segment === GENERAL_SEGMENT)),
  );
  const approved = prospects
    .filter((p) => p.outcome === "open" && p.status !== "disqualified")
    .map((p) => ({ id: p.id, name: p.company_name, hasEmail: Boolean(p.company_email || p.hasContactEmail) }));
  return {
    product,
    workspace,
    icp,
    campaign,
    audience,
    approved,
    stage: launchStage({
      hasProfile: Boolean(product.product_profile),
      // A profile drafted for consumers says nothing about companies yet (DISC-LAUNCH-P0-02.1).
      icpStatus: icp && !(icp.industries.length === 0 && (icp.status === "draft" || readIdealUser(icp.audience))) ? icp.status : null,
      approvedCompanies: approved.length,
      campaign: campaign ? { status: campaign.campaign.status, written, audience: audience?.enrol.length ?? 0 } : null,
    }),
  };
}

async function loadToChange(productId: string): Promise<LaunchState> {
  const state = await loadLaunch(productId);
  if (!state) throw new Error("Offering not found.");
  await authoriseCampaigns(state.workspace.id);
  return state;
}

/** `more`: another automatic step follows. The page re-reads where the offering stands. */
export type AdvanceResult = { stage: LaunchStage; more: boolean };

/** Does the one automatic step the offering is at, if any, and says whether another follows. */
export async function advanceLaunch(productId: string): Promise<AdvanceResult> {
  const { stage, product, workspace, icp, ...rest } = await loadToChange(productId);
  if (stage === "read") {
    await understandProduct(productId);
    await suggestBuyers(productId);
    return { stage: "customer", more: true };
  }
  // Sold to consumers: the rest of the way is `people.ts`, which the person confirms.
  if (audienceTypeOf(product) === "consumer") {
    if (!readIdealUser(icp?.audience)) await generateIcp(productId);
    return { stage: "confirm", more: false };
  }
  if (stage === "customer") {
    await generateIcp(productId, { force: icp?.status === "approved" });
    return { stage: "confirm", more: (await getAiApprovalMode(product.business_id)) === "auto" };
  }
  if (stage === "confirm" && icp && (await getAiApprovalMode(product.business_id)) === "auto") {
    // The business chose "Approve automatically" (DISC-AI-APPROVAL-01).
    await approveIcpProfile(icp.id);
    await searchAfterApproval(workspace.id);
    return { stage: "choose", more: false };
  }
  if (stage === "write") {
    await writeEmails(workspace.id, rest.campaign);
    return { stage: "start", more: false };
  }
  return { stage, more: false };
}

/** Until a person has said who buys it, an offering whose profile speaks only of consumers is
 * worked as one. A plain word match, shown on the next screen with a way to change it. */
async function suggestBuyers(productId: string): Promise<void> {
  const product = await getProduct(productId);
  if (!product || product.audience_confirmed_at || suggestAudienceType(product) !== "consumer") return;
  const supabase = await createClient();
  const { error } = await supabase.from("products").update({ audience_type: "consumer" }).eq("id", productId).is("audience_confirmed_at", null);
  if (error) throw error;
}

/** "It sells to consumers instead" (or to companies): the person's own answer, which decides
 * the rest of the flow. */
export async function switchBuyers(productId: string, to: Exclude<AudienceType, "both">): Promise<void> {
  const { icp } = await loadToChange(productId);
  await setAudienceType(productId, to);
  if (icp?.status !== "draft") return;
  // The draft describes the other kind of buyer, so it is written again rather than shown.
  const supabase = await createClient();
  const { error } = await supabase
    .from("icp_profiles")
    .update(to === "consumer" ? { audience: null } : { industries: [] })
    .eq("id", icp.id)
    .eq("status", "draft");
  if (error) throw error;
}

/** A draft campaign to the approved companies, then its three emails. Nothing is sent. */
async function writeEmails(workspaceId: string, current: CampaignDetail | null): Promise<void> {
  let campaignId = current?.campaign.status === "draft" ? current.campaign.id : null;
  if (!campaignId) {
    campaignId = await createCampaign(workspaceId);
    // The person ticked these companies, so none needs marking qualified as well. Companies
    // they approve later join it; the Start dialog says so before anything is sent.
    const saved = await updateCampaignSettings(campaignId, { audience: { onlyQualified: false }, autoEnroll: true });
    if (saved.status === "refused") throw new Error(saved.message);
    const created = (await getCampaignDetail(campaignId))!;
    // With no address to write to there is nothing to spend AI credits on.
    if ((await previewAudience(created.campaign)).enrol.length === 0) return;
  }
  const outcome = await writeCampaignMessages(campaignId);
  if (outcome.status === "refused") throw new Error(outcome.message);
  // A line of work whose own text failed gets the general one; without that there are no emails.
  const general = outcome.failed.find((entry) => entry.segment === GENERAL_SEGMENT);
  if (general) throw new Error(general.reason);
}

/** Searches for what the approved ideal customer says. Campaign emails go to companies, so
 * companies are what this flow looks for, whoever else buys the offering. */
async function search(workspaceId: string): Promise<FirstSearchResult> {
  const icp = await getIcpProfile(workspaceId);
  if (!icp) return { status: "not_run", message: "Say who buys it first." };
  return runFirstSearch(workspaceId, icp, "business");
}

/** The search that follows an approval. The approval stands whatever the search does, so a
 * search that couldn't run is a reason to show beside the companies, not a failed approval. */
async function searchAfterApproval(workspaceId: string): Promise<FirstSearchResult> {
  try {
    return await search(workspaceId);
  } catch (error) {
    return { status: "not_run", message: error instanceof Error ? error.message : "The search didn't run. Press Search again." };
  }
}

/** The two lists as typed in one line each. */
export type ConfirmInput = { name: string; industries: string; places: string };

/** "Looks right": saves what the person changed, approves the ideal customer and searches. */
export async function confirmLaunch(productId: string, input: ConfirmInput): Promise<FirstSearchResult> {
  const { product, workspace, icp } = await loadToChange(productId);
  if (!icp) throw new Error("Say who buys it first.");
  if (!input.name.trim()) throw new Error("Give what you sell a name.");
  const industries = editedList(input.industries, icp.industries);
  const places = editedList(input.places, icp.geographies);
  if (industries.length === 0) throw new Error("Say what kind of companies buy it.");

  if (input.name.trim() !== product.name) await updateProduct(productId, { name: input.name.trim() });
  if (industries !== icp.industries || places !== icp.geographies) {
    await updateIcpProfile(icp.id, {
      name: icp.name,
      description: icp.description ?? "",
      industries,
      companySizes: icp.company_sizes,
      geographies: places,
      roles: icp.roles,
      painPoints: icp.pain_points,
      buyingSignals: icp.buying_signals,
      exclusions: icp.exclusions,
      revenue: icp.revenue,
      businessModel: icp.business_model,
      technology: icp.technology,
      growthStage: icp.growth_stage,
      existingTools: icp.existing_tools,
      evidence: icp.evidence,
    });
  }
  // They confirmed a profile of companies, which answers "Who buys this?" if nobody had.
  if (!product.audience_confirmed_at) await setAudienceType(productId, audienceTypeOf(product) === "both" ? "both" : "business");
  await approveIcpProfile(icp.id);
  return searchAfterApproval(workspace.id);
}

export async function searchAgain(productId: string): Promise<FirstSearchResult> {
  const { workspace } = await loadToChange(productId);
  return search(workspace.id);
}

const LOOKUPS_AT_ONCE = 10;
const LOOKUP_BUDGET_MS = 45_000;

/** Fills each approved company's empty general email from its own website, where it publishes
 * one. Best effort: a site that can't be read leaves the company as it was. */
export async function fillMailboxes(workspaceId: string, prospectIds: string[]): Promise<number> {
  if (prospectIds.length === 0) return 0;
  const chosen = new Set(prospectIds);
  const queue = (await listProspects(workspaceId, { shortlisted: true, kind: "company" })).filter(
    (p) => chosen.has(p.id) && p.website && !p.company_email && !p.hasContactEmail,
  );
  const until = Date.now() + LOOKUP_BUDGET_MS;
  let filled = 0;
  const worker = async () => {
    for (let prospect = queue.shift(); prospect && Date.now() < until; prospect = queue.shift()) {
      try {
        const website = normalizeWebsiteUrl(prospect.website!);
        if (!website.ok) continue;
        const { mailbox } = await readWebsiteContact(website.url);
        if (await fillGeneralEmail(prospect, mailbox && published(mailbox))) filled += 1;
      } catch (error) {
        console.error("Reading a company's website for its address failed:", error instanceof Error ? error.message : error);
      }
    }
  };
  await Promise.all(Array.from({ length: LOOKUPS_AT_ONCE }, worker));
  return filled;
}

const published = (mailbox: { email: string; foundOn: string }) => ({
  email: mailbox.email,
  source: { provider: "company_website", name: "The company's own website", url: mailbox.foundOn, observedAt: new Date().toISOString() },
});

/** Approves the ticked companies and looks up where to write to them. */
export async function chooseCompanies(productId: string, suggestionIds: string[]): Promise<{ added: number }> {
  const { workspace } = await loadToChange(productId);
  const { added, prospects, enrichmentQueuedFor } = await approveSuggestionsAndQueueEnrichment(workspace.id, suggestionIds);
  // In this order: both fill only what is empty, and each notes its source on the same row.
  if (enrichmentQueuedFor.length > 0) await runQueuedEnrichmentNow(enrichmentQueuedFor);
  await fillMailboxes(workspace.id, prospects.map((p) => p.id));
  return { added };
}

export type AddCompanyOutcome =
  | { status: "added" | "already_here"; prospectId: string; name: string; hasEmail: boolean; researchError: string | null }
  | { status: "refused"; message: string };

/** A company the person already has in mind, from its website: its name and mailbox are read
 * from the site, then it is researched (AI) so its page has a full profile. */
export async function addCompanyByWebsite(productId: string, rawUrl: string): Promise<AddCompanyOutcome> {
  const { workspace, product } = await loadToChange(productId);
  const website = normalizeWebsiteUrl(rawUrl);
  if (!website.ok) return { status: "refused", message: website.error };
  const host = hostOf(website.url)!;
  if (product.website && host === hostOf(product.website)) return { status: "refused", message: "That is your own website. Enter the website of a company you want to sell to." };
  const duplicate = await findDuplicateProspect(workspace.id, { companyName: host, website: website.url });
  if (duplicate) return { status: "already_here", prospectId: duplicate.id, name: duplicate.company_name, hasEmail: true, researchError: null };

  const contact = await readWebsiteContact(website.url);
  if (!contact.reachable) return { status: "refused", message: "We couldn't open that website. Check the address, or add the company on Prospects." };
  const prospect = await createProspect(workspace.id, { companyName: contact.siteName ?? host, website: website.url }, { shortlist: true });
  if (contact.mailbox) await fillGeneralEmail(prospect, published(contact.mailbox));
  let researchError: string | null = null;
  try {
    await researchProspect(prospect.id);
  } catch (error) {
    // The company is added either way; its page offers Research again.
    researchError = error instanceof Error ? error.message : "Research failed.";
  }
  return { status: "added", prospectId: prospect.id, name: prospect.company_name, hasEmail: Boolean(contact.mailbox), researchError };
}

/** Each offering's newest campaign status and whether its ideal customer is approved, for
 * the Acquisition list. Read under the member's session. */
export async function launchProgressOf(workspaceIds: string[]): Promise<Map<string, { icpApproved: boolean; latestCampaign: string | null }>> {
  const progress = new Map(workspaceIds.map((id) => [id, { icpApproved: false, latestCampaign: null as string | null }]));
  if (workspaceIds.length === 0) return progress;
  const supabase = await createClient();
  const [icps, campaigns] = await Promise.all([
    supabase.from("icp_profiles").select("workspace_id, status").in("workspace_id", workspaceIds),
    supabase.from("outreach_campaigns").select("workspace_id, status, created_at").in("workspace_id", workspaceIds).order("created_at", { ascending: false }),
  ]);
  if (icps.error) throw icps.error;
  if (campaigns.error) throw campaigns.error;
  for (const row of icps.data ?? []) if (row.status === "approved" && progress.has(row.workspace_id)) progress.get(row.workspace_id)!.icpApproved = true;
  for (const row of campaigns.data ?? []) {
    const entry = progress.get(row.workspace_id);
    if (entry && entry.latestCampaign === null) entry.latestCampaign = row.status;
  }
  return progress;
}
