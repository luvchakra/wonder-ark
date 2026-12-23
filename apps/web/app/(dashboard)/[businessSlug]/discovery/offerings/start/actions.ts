"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { runAiAction, type AiActionState } from "@cofounderai/core/actions/ai-action-state";
import { businessPath } from "@/lib/business-path";
import { confirmCampaignPreview } from "@cofounderai/module-discovery/lib/campaigns/campaigns";
import type { FirstSearchResult } from "@cofounderai/module-discovery/lib/data-sources/first-search";
import {
  addCompanyByWebsite,
  advanceLaunch,
  chooseCompanies,
  confirmLaunch,
  searchAgain,
  startFromWebsite,
} from "@cofounderai/module-discovery/lib/launch/launch";
import type { LaunchStage } from "@cofounderai/module-discovery/lib/launch/stage";
import { activateCampaignAction, testMailboxAction } from "../[productId]/campaigns/actions";

/**
 * DISC-LAUNCH-P0-01.1: the guided flow's actions. Each passes on what the form posted; the
 * library resolves the workspace from the offering, checks the licence and discovery.manage,
 * and decides. A refusal comes back as state so its reason reaches the screen.
 */
async function flowPath(businessId: string, productId: string) {
  return `${await businessPath(businessId)}/discovery/offerings/start/${productId}`;
}

export async function startFromWebsiteAction(businessId: string, _prev: AiActionState, formData: FormData): Promise<AiActionState> {
  return runAiAction(async () => {
    const outcome = await startFromWebsite(businessId, String(formData.get("website") ?? ""));
    if (outcome.status === "refused") throw new Error(outcome.message);
    redirect(`${await flowPath(businessId, outcome.productId)}?go=1`);
  });
}

export async function advanceLaunchAction(productId: string): Promise<{ stage: LaunchStage; more: boolean; error?: string }> {
  try {
    return await advanceLaunch(productId);
  } catch (error) {
    unstable_rethrow(error);
    return { stage: "read", more: false, error: error instanceof Error ? error.message : "Something went wrong." };
  }
}

function searchNote(result: FirstSearchResult): string {
  const note = result.status === "not_run" ? result.message : result.added === 0 ? "The search found no new companies. Change what to look for in Setup, or add one below." : null;
  return note ? `?note=${encodeURIComponent(note)}` : "";
}

export async function confirmLaunchAction(businessId: string, productId: string, _prev: AiActionState, formData: FormData): Promise<AiActionState> {
  return runAiAction(async () => {
    const result = await confirmLaunch(productId, {
      name: String(formData.get("name") ?? ""),
      industries: String(formData.get("industries") ?? ""),
      places: String(formData.get("places") ?? ""),
    });
    const path = await flowPath(businessId, productId);
    revalidatePath(path);
    redirect(`${path}${searchNote(result)}`);
  });
}

export async function searchAgainAction(businessId: string, productId: string): Promise<AiActionState> {
  return runAiAction(async () => {
    const result = await searchAgain(productId);
    const path = await flowPath(businessId, productId);
    revalidatePath(path);
    redirect(`${path}${searchNote(result)}`);
  });
}

export async function chooseCompaniesAction(businessId: string, productId: string, formData: FormData): Promise<void> {
  await chooseCompanies(productId, formData.getAll("ids").map(String));
  const path = await flowPath(businessId, productId);
  revalidatePath(path);
  redirect(`${path}?go=1`);
}

export async function addCompanyAction(businessId: string, productId: string, _prev: AiActionState, formData: FormData): Promise<AiActionState> {
  return runAiAction(async () => {
    const outcome = await addCompanyByWebsite(productId, String(formData.get("website") ?? ""));
    if (outcome.status === "refused") throw new Error(outcome.message);
    const path = await flowPath(businessId, productId);
    revalidatePath(path);
    const note =
      outcome.status === "already_here"
        ? `${outcome.name} is already in your prospects.`
        : `Added ${outcome.name}.${outcome.hasEmail ? "" : " Its website shows no general email address, so add one on its page to email it."}${outcome.researchError ? ` It wasn't researched: ${outcome.researchError}` : ""}`;
    redirect(`${path}?choose=1&note=${encodeURIComponent(note)}`);
  });
}

export async function connectMailboxAction(
  businessId: string,
  productId: string,
  workspaceId: string,
  campaignId: string,
  prev: AiActionState,
  formData: FormData,
): Promise<AiActionState> {
  const state = await testMailboxAction(businessId, productId, workspaceId, campaignId, prev, formData);
  revalidatePath(await flowPath(businessId, productId));
  return state;
}

/** Start: the person has the real emails in front of them, so this one press (and its dialog)
 * both confirms the preview and activates. Both keep every check they have on their own. */
export async function startCampaignAction(businessId: string, productId: string, campaignId: string): Promise<AiActionState> {
  const confirmed = await runAiAction(async () => {
    const outcome = await confirmCampaignPreview(campaignId);
    if (outcome.status !== "saved") throw new Error(outcome.message);
  });
  if (confirmed) return confirmed;
  const state = await activateCampaignAction(businessId, productId, campaignId);
  revalidatePath(await flowPath(businessId, productId));
  return state;
}
