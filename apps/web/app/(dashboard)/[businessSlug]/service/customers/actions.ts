"use server";

import { businessPath } from "@/lib/business-path";
import { revalidatePath } from "next/cache";
import type { FsmCustomerPatch } from "@cofounderai/module-fsm/lib/customers/types";
import { updateFsmCustomer } from "@cofounderai/module-fsm/lib/customers/mutations";

export async function updateFsmCustomerAction(
  businessId: string,
  partyId: string,
  patch: FsmCustomerPatch,
): Promise<{ error: string } | void> {
  try {
    await updateFsmCustomer(businessId, partyId, patch);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Something went wrong." };
  }
  revalidatePath(`${await businessPath(businessId)}/service/customers`);
}
