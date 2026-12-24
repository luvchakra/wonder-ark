"use server";

import { businessPath } from "@/lib/business-path";
import { revalidatePath } from "next/cache";
import { createChannel, setChannelActive } from "@cofounderai/module-crm/lib/channels/mutations";
import type { ChannelKind } from "@cofounderai/module-crm/lib/channels/types";
import {
  connectMetaAccount,
  disconnectChannelAccount,
  setInstantReplyMode,
  type ConnectMetaAccountResult,
} from "@cofounderai/module-crm/lib/channel-accounts/mutations";
import type { InstantReplyMode } from "@cofounderai/module-crm/lib/channel-accounts/types";
import type { MetaPageProvider } from "@cofounderai/module-crm/lib/meta/connect-page";
import { saveInstantAckText } from "@cofounderai/module-crm/lib/instant-reply/settings";

async function detailPath(businessId: string) {
  return `${await businessPath(businessId)}/crm/channels`;
}

export async function createChannelAction(businessId: string, kind: ChannelKind, name: string): Promise<void> {
  await createChannel(businessId, kind, name);
  revalidatePath(await detailPath(businessId));
}

export async function setChannelActiveAction(businessId: string, channelId: string, isActive: boolean): Promise<void> {
  await setChannelActive(businessId, channelId, isActive);
  revalidatePath(await detailPath(businessId));
}

export async function connectMetaAccountAction(
  businessId: string,
  input: { channelId: string; provider: MetaPageProvider; accessToken: string; appSecret: string },
): Promise<ConnectMetaAccountResult> {
  const result = await connectMetaAccount(businessId, { ...input, accessToken: input.accessToken.trim(), appSecret: input.appSecret.trim() });
  if (result.ok) revalidatePath(await detailPath(businessId));
  return result;
}

export async function disconnectChannelAccountAction(businessId: string, channelAccountId: string): Promise<void> {
  await disconnectChannelAccount(businessId, channelAccountId);
  revalidatePath(await detailPath(businessId));
}

export async function setInstantReplyModeAction(businessId: string, channelAccountId: string, mode: InstantReplyMode): Promise<void> {
  await setInstantReplyMode(businessId, channelAccountId, mode);
  revalidatePath(await detailPath(businessId));
}

/** CRM-INSTANT-ACK-01: the acknowledgement text. */
export async function saveInstantAckTextAction(businessId: string, text: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const result = await saveInstantAckText(businessId, text);
  if (result.ok) revalidatePath(await detailPath(businessId));
  return result;
}
