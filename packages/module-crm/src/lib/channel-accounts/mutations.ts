import { brandName } from "@cofounderai/core/lib/brand";
import { requireModule } from "@cofounderai/core/licensing/queries";
import { requirePermission } from "@cofounderai/core/rbac/require-permission";
import { writeAuditLog } from "@cofounderai/core/audit/mutations";
import { isOfferedInstantReplyMode, ACK_SUPPORTED_PROVIDERS } from "../instant-reply/acknowledgement";
import { encryptApiKey } from "@cofounderai/core/crypto/api-key";
import { createClient } from "../../db/server";
import { checkMetaPage, type MetaPageProvider } from "../meta/connect-page";
import type { InstantReplyMode } from "./types";

export type ConnectMetaAccountResult = { ok: true; subscribed: boolean } | { ok: false; error: string };

/**
 * CRM-META-APP-01: connects a business's Instagram account or Facebook Page through its own
 * Meta app. The Page access token is checked with Meta first, which also gives the account id
 * (see meta/connect-page.ts for why it is never typed in). Connecting the same account again
 * replaces its token and App Secret, so an expired token or a disconnected account is fixed by
 * connecting again. Token and secret are encrypted (core/crypto/api-key.ts).
 */
export async function connectMetaAccount(
  businessId: string,
  input: { channelId: string; provider: MetaPageProvider; accessToken: string; appSecret: string },
): Promise<ConnectMetaAccountResult> {
  await requireModule(businessId, "crm");
  await requirePermission(businessId, "channel_connections.manage");
  if (!(ACK_SUPPORTED_PROVIDERS as readonly string[]).includes(input.provider)) return { ok: false, error: "Choose Instagram or Facebook Messenger." };
  if (!input.accessToken || !input.appSecret) return { ok: false, error: "The Page access token and App Secret are both required." };

  const page = await checkMetaPage(input.provider, input.accessToken);
  if (!page.ok) return page;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const values = {
    channel_id: input.channelId,
    access_token_encrypted: encryptApiKey(input.accessToken),
    app_secret_encrypted: encryptApiKey(input.appSecret),
    status: "connected",
  };
  const { data: updated, error: updateError } = await supabase
    .from("channel_accounts")
    .update(values)
    .eq("business_id", businessId)
    .eq("provider", input.provider)
    .eq("external_account_id", page.externalAccountId)
    .select("id");
  if (updateError) throw updateError;

  let accountId = updated?.[0]?.id as string | undefined;
  if (!accountId) {
    const { data: created, error } = await supabase
      .from("channel_accounts")
      .insert({ business_id: businessId, provider: input.provider, external_account_id: page.externalAccountId, ...values })
      .select("id")
      .single();
    if (error?.code === "23505") return { ok: false, error: `This account is already connected to another ${brandName()} business.` };
    if (error) throw error;
    accountId = created.id;
  }

  await writeAuditLog({
    businessId,
    actorId: user?.id ?? null,
    action: "crm_channel_account.connected",
    entityType: "crm_channel_account",
    entityId: accountId!,
    after: { provider: input.provider, external_account_id: page.externalAccountId, status: "connected" },
  });
  return { ok: true, subscribed: page.subscribed };
}

/** See tickets/mutations.ts#updateTicketStatus's own doc comment for why this checks
 * the row actually came back instead of trusting a plain `.update()` with no
 * `.select()`. */
export async function disconnectChannelAccount(businessId: string, channelAccountId: string): Promise<void> {
  await requireModule(businessId, "crm");
  await requirePermission(businessId, "channel_connections.manage");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("channel_accounts")
    .update({ status: "revoked" })
    .eq("business_id", businessId)
    .eq("id", channelAccountId)
    .select("id");
  if (error) throw error;
  if (!data || data.length === 0) {
    throw new Error("This channel account could not be updated -- it may have been removed, or your access to it may have changed.");
  }
}

/** CRM-INSTANT-ACK-01: only the offered modes, and the acknowledgement only on a provider
 * that has an inbound-and-send path here (Instagram DM, Facebook Messenger). */
export async function setInstantReplyMode(businessId: string, channelAccountId: string, mode: InstantReplyMode): Promise<void> {
  await requireModule(businessId, "crm");
  await requirePermission(businessId, "channel_connections.manage");
  if (!isOfferedInstantReplyMode(mode)) throw new Error("That instant-reply option isn't available.");

  const supabase = await createClient();
  const { data: account, error: accountError } = await supabase
    .from("channel_accounts")
    .select("id, provider, instant_reply_mode")
    .eq("business_id", businessId)
    .eq("id", channelAccountId)
    .maybeSingle();
  if (accountError) throw accountError;
  if (!account) {
    throw new Error("This channel account could not be updated -- it may have been removed, or your access to it may have changed.");
  }
  if (mode !== "off" && !(ACK_SUPPORTED_PROVIDERS as readonly string[]).includes(account.provider)) {
    throw new Error("Instant acknowledgement isn't supported for this provider yet.");
  }

  const { data, error } = await supabase
    .from("channel_accounts")
    .update({ instant_reply_mode: mode })
    .eq("business_id", businessId)
    .eq("id", channelAccountId)
    .select("id");
  if (error) throw error;
  if (!data || data.length === 0) {
    throw new Error("This channel account could not be updated -- it may have been removed, or your access to it may have changed.");
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  await writeAuditLog({
    businessId,
    actorId: user?.id ?? null,
    action: "crm_channel_account.instant_reply_mode_changed",
    entityType: "crm_channel_account",
    entityId: channelAccountId,
    before: { instant_reply_mode: account.instant_reply_mode },
    after: { instant_reply_mode: mode },
  });
}
