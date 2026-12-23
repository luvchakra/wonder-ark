"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { runAiAction, type AiActionState } from "@cofounderai/core/actions/ai-action-state";
import { switchBuyers } from "@cofounderai/module-discovery/lib/launch/launch";
import { advancePeople, choosePlaces, confirmPeople, findPlaces, writePlace } from "@cofounderai/module-discovery/lib/launch/people";
import type { PeopleStage } from "@cofounderai/module-discovery/lib/launch/people-stage";
import { businessPath } from "@/lib/business-path";

/**
 * DISC-LAUNCH-P0-02.1: the consumer flow's actions. Each passes on what the form posted; the
 * library resolves the workspace from the offering, checks the licence and discovery.manage,
 * and decides. A refusal comes back as state so its reason reaches the screen.
 */
async function startPath(businessId: string, productId: string) {
  return `${await businessPath(businessId)}/discovery/offerings/start/${productId}`;
}

export async function advancePeopleAction(productId: string): Promise<{ stage: PeopleStage; more: boolean; error?: string }> {
  try {
    return await advancePeople(productId);
  } catch (error) {
    unstable_rethrow(error);
    return { stage: "customer", more: false, error: error instanceof Error ? error.message : "Something went wrong." };
  }
}

export async function confirmPeopleAction(businessId: string, productId: string, _prev: AiActionState, formData: FormData): Promise<AiActionState> {
  return runAiAction(async () => {
    const field = (name: string) => String(formData.get(name) ?? "");
    await confirmPeople(productId, { name: field("name"), line: field("line"), interests: field("interests"), places: field("places") });
    const path = `${await startPath(businessId, productId)}/people`;
    revalidatePath(path);
    redirect(`${path}?go=1`);
  });
}

export async function switchBuyersAction(businessId: string, productId: string, to: "business" | "consumer"): Promise<AiActionState> {
  return runAiAction(async () => {
    await switchBuyers(productId, to);
    const path = await startPath(businessId, productId);
    revalidatePath(path, "layout");
    redirect(`${path}${to === "consumer" ? "/people" : ""}?go=1`);
  });
}

export async function findPlacesAction(businessId: string, productId: string): Promise<AiActionState> {
  return runAiAction(async () => {
    const result = await findPlaces(productId);
    if (result.status === "not_run") throw new Error(result.message);
    if (result.added === 0) throw new Error("The search found no new places. Change what they follow in Setup, then search again.");
    revalidatePath(`${await startPath(businessId, productId)}/people`);
  });
}

export async function choosePlacesAction(businessId: string, productId: string, formData: FormData): Promise<void> {
  const { added, written } = await choosePlaces(productId, formData.getAll("ids").map(String));
  const path = `${await startPath(businessId, productId)}/people`;
  revalidatePath(path);
  const note = written < added ? `Added ${added}. ${written === 0 ? "None" : `Only ${written}`} could be written for; press Write it on the rest.` : null;
  redirect(note ? `${path}?note=${encodeURIComponent(note)}` : path);
}

export async function writePlaceAction(businessId: string, productId: string, prospectId: string): Promise<AiActionState> {
  return runAiAction(async () => {
    await writePlace(productId, prospectId);
    revalidatePath(`${await startPath(businessId, productId)}/people`);
  });
}
