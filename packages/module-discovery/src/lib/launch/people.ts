import { platformSender } from "@cofounderai/core/email/platform-mailer";
import { SITE_URL } from "@cofounderai/core/site";
import { createClient } from "../../db/server";
import { generateIcp } from "../ai/generate-icp";
import { listLeads } from "../audience/leads";
import { getSignupPage, saveSignupPage } from "../audience/pages";
import type { SignupPage } from "../audience/types";
import { authoriseCampaigns } from "../campaigns/campaigns";
import { getSenderMailbox } from "../campaigns/mailbox";
import { generateChannelDraft } from "../channels/drafts";
import { dmPlatformOf, type DmPlatform } from "../channels/reach";
import { approveSuggestionsAndQueueEnrichment } from "../data-sources/approval";
import { runFirstSearch, type FirstSearchResult } from "../data-sources/first-search";
import { safeHttpUrl } from "../data-sources/suggestions";
import { audienceTypeOf, idealUserContent, readIdealUser, type IdealUser } from "../icp/audience";
import { approveIcpProfile, updateIcpProfile } from "../icp/mutations";
import { getIcpProfile } from "../icp/queries";
import type { IcpProfile } from "../icp/types";
import { setAudienceType } from "../offerings/audience-type";
import { listProspects } from "../prospects/queries";
import type { Prospect } from "../prospects/types";
import { updateProduct } from "../tenancy/mutations";
import { getBusiness, getProduct, getWorkspaceForProduct } from "../tenancy/queries";
import type { Product, Workspace } from "../tenancy/types";
import { peopleStage, signupCounts, type PeopleStage, type SignupCounts } from "./people-stage";
import { listLaunchPosts, writeLaunchPosts, type LaunchPost } from "./posts";
import { editedList } from "./stage";

/**
 * DISC-LAUNCH-P0-02.1: the counterpart of `launch.ts` for an offering sold to consumers
 * (owner, 2026-12-23: "a similar customer acquisition feature for B2C businesses").
 *
 * Private people are never searched for or written to first (DISC-CONS-P0-05.x). The flow
 * brings them in instead: a sign-up page, posts the person shares, and the places where
 * their customers gather, each with its own link so every sign-up says where it came from.
 * People who join agreed to hear from the business, and get its confirmation email with
 * their own link to pass on.
 *
 * It adds no second way to do anything: the ideal user, the sign-up page, the search for
 * places and their drafts are the offering's own. WonderArk posts nothing and messages no
 * place; the person does.
 */
export type PeopleState = {
  product: Product;
  workspace: Workspace;
  icp: IcpProfile | null;
  idealUser: IdealUser | null;
  page: SignupPage | null;
  posts: LaunchPost[];
  stage: PeopleStage;
};

export async function loadPeople(productId: string): Promise<PeopleState | null> {
  const product = await getProduct(productId);
  const workspace = product ? await getWorkspaceForProduct(product.id) : null;
  if (!product || !workspace) return null;
  const [icp, page, posts] = await Promise.all([getIcpProfile(workspace.id), getSignupPage(workspace.id), listLaunchPosts(product.business_id, product.id)]);
  const idealUser = readIdealUser(icp?.audience);
  return {
    product,
    workspace,
    icp,
    idealUser,
    page,
    posts,
    stage: peopleStage({ hasIdealUser: idealUser !== null, approved: icp?.status === "approved", pageOpen: page?.enabled === true, posts: posts.length }),
  };
}

async function loadToChange(productId: string): Promise<PeopleState> {
  const state = await loadPeople(productId);
  if (!state) throw new Error("Offering not found.");
  // The licence and discovery.manage.
  await authoriseCampaigns(state.workspace.id);
  if (audienceTypeOf(state.product) === "business") throw new Error("This offering is sold to companies.");
  return state;
}

/** Does the one automatic step the offering is at, if any. The person confirms in between. */
export async function advancePeople(productId: string): Promise<{ stage: PeopleStage; more: boolean }> {
  const { stage, product, workspace, icp, page } = await loadToChange(productId);
  if (stage === "customer") {
    // Drafting over an approved company profile (an offering sold to both) would undo it.
    if (icp?.status === "approved") throw new Error("Add your Ideal user on the ideal customer page first.");
    await generateIcp(productId);
    return { stage: "confirm", more: false };
  }
  if (stage === "write") {
    const business = await getBusiness(product.business_id);
    await writeLaunchPosts({ product, workspaceId: workspace.id, businessName: business?.name ?? product.name, icp: icp!, signupLine: page?.value_line ?? null });
    return { stage: "share", more: false };
  }
  return { stage, more: false };
}

export type ConfirmPeopleInput = { name: string; line: string; interests: string; places: string };

/** "Looks right": saves what the person changed, approves the ideal user, opens the sign-up
 * page and looks for places. The search is extra: whatever it does, the rest stands. */
export async function confirmPeople(productId: string, input: ConfirmPeopleInput): Promise<void> {
  const { product, workspace, icp, idealUser, page } = await loadToChange(productId);
  if (!icp || !idealUser) throw new Error("Say who buys it first.");
  const name = input.name.trim();
  if (!name) throw new Error("Give what you sell a name.");
  if (!input.line.trim()) throw new Error("Write one line for your sign-up page.");
  const interests = editedList(input.interests, idealUser.interests);
  const places = editedList(input.places, icp.geographies);

  if (name !== product.name) await updateProduct(productId, { name });
  if (interests !== idealUser.interests || places !== icp.geographies) {
    await updateIcpProfile(icp.id, {
      name: icp.name,
      description: icp.description ?? "",
      industries: icp.industries,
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
      audience: { ...idealUserContent(idealUser), interests },
    });
  }
  if (!product.audience_confirmed_at) await setAudienceType(productId, audienceTypeOf(product));
  await saveSignupPage(workspace.id, { enabled: true, valueLine: input.line, questions: page?.questions ?? [], consentText: page?.consent_text });
  await approveIcpProfile(icp.id);
  try {
    await searchPlaces(workspace.id);
  } catch (error) {
    // Share offers the search again, with its reason.
    console.error("Looking for places after the approval failed:", error instanceof Error ? error.message : error);
  }
}

async function searchPlaces(workspaceId: string): Promise<FirstSearchResult> {
  const icp = await getIcpProfile(workspaceId);
  if (!icp) return { status: "not_run", message: "Say who buys it first." };
  return runFirstSearch(workspaceId, icp, "consumer");
}

export async function findPlaces(productId: string): Promise<FirstSearchResult> {
  const { workspace } = await loadToChange(productId);
  return searchPlaces(workspace.id);
}

/** What suits a place: a message to its owner where one can be sent, a post where members
 * post, otherwise an email asking its owner to share. */
export function draftFor(place: Pick<Prospect, "source_ref" | "channel_type">): "dm" | "post" | "pitch" {
  if (dmPlatformOf(place.source_ref)) return "dm";
  return place.channel_type === "community" || place.channel_type === "forum" ? "post" : "pitch";
}

export const MAX_PLACES_AT_ONCE = 10;
const DRAFTS_AT_ONCE = 5;

/** Approves the ticked places and writes one draft for each. A place whose draft fails is
 * kept, and offers Write it again. */
export async function choosePlaces(productId: string, suggestionIds: string[]): Promise<{ added: number; written: number }> {
  if (suggestionIds.length > MAX_PLACES_AT_ONCE) throw new Error(`Choose up to ${MAX_PLACES_AT_ONCE} places at a time.`);
  const { workspace } = await loadToChange(productId);
  const { added, prospects } = await approveSuggestionsAndQueueEnrichment(workspace.id, suggestionIds);
  const queue = prospects.filter((prospect) => prospect.kind === "channel");
  let written = 0;
  const worker = async () => {
    for (let place = queue.shift(); place; place = queue.shift()) {
      try {
        if ((await generateChannelDraft(place.id, draftFor(place))).status === "completed") written += 1;
      } catch (error) {
        console.error("Writing a place's draft failed:", error instanceof Error ? error.message : error);
      }
    }
  };
  await Promise.all(Array.from({ length: DRAFTS_AT_ONCE }, worker));
  return { added, written };
}

export async function writePlace(productId: string, prospectId: string): Promise<void> {
  const { workspace } = await loadToChange(productId);
  const place = (await listProspects(workspace.id, { shortlisted: true, kind: "channel" })).find((p) => p.id === prospectId);
  if (!place) throw new Error("That place is no longer on your list.");
  const outcome = await generateChannelDraft(place.id, draftFor(place));
  if (outcome.status === "failed") throw new Error(outcome.message);
}

export type LaunchPlace = {
  id: string;
  name: string;
  type: string | null;
  link: string | null;
  platform: DmPlatform | null;
  kind: "dm" | "post" | "pitch";
  /** The draft as it reads now; null while none is written. */
  text: string | null;
};

/** The places the person chose, each with its newest draft. */
export async function listPlaces(businessId: string, workspaceId: string): Promise<LaunchPlace[]> {
  const places = (await listProspects(workspaceId, { shortlisted: true, kind: "channel" })).filter((p) => p.outcome === "open" && p.status !== "disqualified");
  if (places.length === 0) return [];
  const ids = places.map((place) => place.id);
  const supabase = await createClient();
  const [posts, messages] = await Promise.all([
    supabase.from("marketing_content").select("prospect_id, body").eq("business_id", businessId).in("prospect_id", ids).neq("status", "archived").order("created_at", { ascending: false }),
    supabase.from("messages").select("prospect_id, channel, content").eq("workspace_id", workspaceId).eq("direction", "outbound").in("prospect_id", ids).order("created_at", { ascending: false }),
  ]);
  if (posts.error) throw posts.error;
  if (messages.error) throw messages.error;
  return places.map((place) => {
    const kind = draftFor(place);
    const text =
      kind === "post"
        ? posts.data?.find((row) => row.prospect_id === place.id)?.body
        : messages.data?.find((row) => row.prospect_id === place.id && (kind === "dm") === (row.channel !== "email"))?.content;
    return {
      id: place.id,
      name: place.company_name,
      type: place.channel_type ?? null,
      link: safeHttpUrl(place.source_ref ?? place.website),
      platform: dmPlatformOf(place.source_ref),
      kind,
      text: (text as string | null | undefined) ?? null,
    };
  });
}

export type ShareState = { pageUrl: string; counts: SignupCounts; places: LaunchPlace[]; canEmail: boolean };

export async function loadShare(state: PeopleState): Promise<ShareState> {
  const [leads, places, mailbox, platform] = await Promise.all([
    listLeads(state.workspace.id),
    listPlaces(state.product.business_id, state.workspace.id),
    getSenderMailbox(state.workspace.id),
    platformSender(),
  ]);
  return {
    pageUrl: `${SITE_URL}/p/w/${state.page!.token}`,
    counts: signupCounts(leads),
    places,
    // Whether the confirmation email a new sign-up is promised can go out.
    canEmail: mailbox?.status === "verified" || platform !== null,
  };
}
