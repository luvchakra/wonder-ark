import { signForPurpose, verifyForPurpose } from "@cofounderai/core/crypto/api-key";

const PURPOSE = "crm-meta-webhook-verify";

/**
 * CRM-META-APP-01: the verify token a business enters in its own Meta app. Derived from the
 * business id rather than stored, and self-describing, so the one webhook address can answer
 * Meta's handshake for every business. It only proves the address is ours; deliveries are
 * proved by the App Secret (authorize-delivery.ts).
 */
export function metaVerifyTokenFor(businessId: string): string {
  return `${businessId}.${signForPurpose(PURPOSE, businessId)}`;
}

export function isBusinessMetaVerifyToken(token: string | null): boolean {
  const [businessId, signature, ...rest] = (token ?? "").split(".");
  if (!businessId || !signature || rest.length > 0) return false;
  return verifyForPurpose(PURPOSE, businessId, signature);
}
