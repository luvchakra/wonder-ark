import { createAdminClient } from "@cofounderai/core/db/admin";
import { decryptApiKey } from "@cofounderai/core/crypto/api-key";
import { verifyMetaSignature } from "./verify-meta-signature";

export type MetaDelivery = {
  /** Rows (crm.channel_connection / crm.channel_accounts ids) this delivery may write for. */
  accountRowIds: string[];
  /** The delivery is genuinely from Meta, even if it names no account we know. */
  authentic: boolean;
};

type Candidate = { id: string; app_secret_encrypted: string | null };

/**
 * CRM-META-APP-01: which connected accounts a webhook delivery is allowed to write for.
 *
 * Every business brings its own Meta app, so there is no single secret to check. The account
 * ids in the (still untrusted) body only pick which secrets to try; an account is allowed
 * only if the raw body is signed with *that account's* App Secret. A business that signs a
 * delivery with its own secret but names someone else's account gets nothing. An account with
 * no secret of its own falls back to the platform-wide one, when set.
 */
export async function authorizeMetaDelivery(
  source: "whatsapp" | "meta",
  input: { rawBody: string; signature: string | null; platformSecret: string | null; provider?: "instagram" | "facebook_messenger"; externalAccountIds: string[] },
): Promise<MetaDelivery> {
  const { rawBody, signature, platformSecret } = input;
  // Settled before any lookup, so unsigned junk never reaches the database.
  if (!signature || !/^sha256=[0-9a-f]{64}$/i.test(signature)) return { accountRowIds: [], authentic: false };

  const signedByPlatform = platformSecret ? verifyMetaSignature(rawBody, signature, platformSecret) : false;
  const externalIds = [...new Set(input.externalAccountIds)];
  if (externalIds.length === 0) return { accountRowIds: [], authentic: signedByPlatform };

  const crm = createAdminClient({ schema: "crm" });
  const query =
    source === "whatsapp"
      ? crm.from("channel_connection").select("id, app_secret_encrypted").eq("channel", "whatsapp").eq("provider", "whatsapp_cloud_api").neq("status", "disconnected")
      : crm.from("channel_accounts").select("id, app_secret_encrypted").eq("provider", input.provider!).eq("status", "connected");
  const { data, error } = await query.in("external_account_id", externalIds);
  if (error) throw error;

  const accountRowIds = ((data ?? []) as Candidate[])
    .filter((row) => (row.app_secret_encrypted ? verifyMetaSignature(rawBody, signature, decryptApiKey(row.app_secret_encrypted)) : signedByPlatform))
    .map((row) => row.id);
  return { accountRowIds, authentic: signedByPlatform || accountRowIds.length > 0 };
}
