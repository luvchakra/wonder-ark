import { NextResponse } from "next/server";
import { verifyMetaSubscription } from "@cofounderai/module-crm/lib/webhooks/verify-meta-signature";
import { authorizeMetaDelivery } from "@cofounderai/module-crm/lib/webhooks/authorize-delivery";
import { metaAccountIds, parseMetaSocialPayload } from "@cofounderai/module-crm/lib/social/parse-meta-payload";
import { ingestInboundInstagramComment, ingestInboundSocialMessage } from "@cofounderai/module-crm/lib/social/ingest-inbound-message";
import { platformKey } from "@cofounderai/core/admin/platform-key-store";

/**
 * Combined Instagram DM + Facebook Page Messenger webhook (docs/design/
 * crm-module-design.md Part A, A2's own note: both are reached through the same Meta
 * Graph API and app review process, so one integration with two provider values, not
 * two separate builds). Point the Meta App dashboard's Instagram *and* Messenger
 * webhook subscriptions at this same URL.
 *
 * CRM-08.2/08.3: the DM ingest call below moved from `ingestInboundCrmMessage()` (the
 * old ticket model) to `ingestInboundSocialMessage()` (the new interaction/conversation
 * model) -- everything else in this route (signature verification, the subscription
 * handshake, the DM payload shape it parses) is unchanged, reused as-is per
 * docs/design/crm-backlog-audit.md's retirement table.
 *
 * CRM-08.4 adds Instagram comment handling to this same route -- a completely different
 * webhook field ("comments" under `entry[].changes[]`, not `entry[].messaging[]`), still
 * the same signature/subscription verification underneath.
 */

/** Meta's one-time webhook-registration handshake -- see verify-meta-signature.ts. */
export async function GET(request: Request) {
  const result = verifyMetaSubscription(new URL(request.url).searchParams, await platformKey("CRM_META_WEBHOOK_VERIFY_TOKEN"));
  if (!result.ok) {
    return NextResponse.json({ error: "Verification failed" }, { status: 403 });
  }
  return new NextResponse(result.challenge, { status: 200 });
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  // CRM-META-APP-01: nothing in the body is trusted until it is signed with the App Secret
  // of the account it names (or the platform-wide one, for an account with none of its own).
  const { provider, events } = parseMetaSocialPayload(payload);
  const delivery = await authorizeMetaDelivery("meta", {
    rawBody,
    signature: request.headers.get("x-hub-signature-256"),
    platformSecret: (await platformKey("CRM_META_APP_SECRET")) ?? null,
    provider,
    externalAccountIds: metaAccountIds(payload),
  });
  if (!delivery.authentic) return NextResponse.json({ error: "Invalid signature" }, { status: 401 });

  const authorizedAccountIds = delivery.accountRowIds;
  let processed = 0;
  for (const event of events) {
    const result =
      event.kind === "comment" ? await ingestInboundInstagramComment({ ...event, authorizedAccountIds }) : await ingestInboundSocialMessage({ ...event, provider, authorizedAccountIds });
    if (result.ok) processed += 1;
  }

  // 200 even when nothing matched -- Meta retries aggressively on any non-2xx, and an
  // account that isn't connected here isn't a webhook failure.
  return NextResponse.json({ processed });
}
