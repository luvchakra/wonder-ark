import { NextResponse, after } from "next/server";
import { verifyMetaSubscription } from "@cofounderai/module-crm/lib/webhooks/verify-meta-signature";
import { authorizeMetaDelivery } from "@cofounderai/module-crm/lib/webhooks/authorize-delivery";
import { ingestInboundWhatsAppMessage, whatsAppPhoneNumberIds } from "@cofounderai/module-crm/lib/whatsapp/ingest-inbound-message";
import { processWhatsAppAutoReply } from "@cofounderai/module-crm/lib/ai/auto-reply";
import { platformKey } from "@cofounderai/core/admin/platform-key-store";

/**
 * WhatsApp Business Platform (Cloud API) inbound webhook (docs/design/
 * crm-module-design.md Part A, A2) -- its own integration, separate from the combined
 * Meta (Instagram/Messenger) one at crm-meta, per that doc's own note ("each their own
 * integration"), even though the signature scheme is identical (both are Meta Graph API
 * products).
 *
 * CRM-07.3: the POST handler's message-processing internals were rebuilt on the new
 * provider-neutral `crm.interaction`/`crm.conversation` model (`ingestInboundWhatsAppMessage()`)
 * per docs/design/crm-backlog-audit.md's retirement table -- this is the one webhook Meta
 * can be configured to POST to, so there is no parallel-run option the way a new UI route
 * has; `verify-meta-signature.ts` (both GET and POST) is unaffected, reused as-is.
 */

export async function GET(request: Request) {
  const result = verifyMetaSubscription(new URL(request.url).searchParams, await platformKey("CRM_WHATSAPP_WEBHOOK_VERIFY_TOKEN"));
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

  // CRM-META-APP-01: see crm-meta's route -- the App Secret checked is the named number's own.
  const delivery = await authorizeMetaDelivery("whatsapp", {
    rawBody,
    signature: request.headers.get("x-hub-signature-256"),
    platformSecret: (await platformKey("CRM_WHATSAPP_APP_SECRET")) ?? null,
    externalAccountIds: whatsAppPhoneNumberIds(payload),
  });
  if (!delivery.authentic) return NextResponse.json({ error: "Invalid signature" }, { status: 401 });

  const results = await ingestInboundWhatsAppMessage(payload, delivery.accountRowIds);

  // PLATFORM-P1-12.5/12.6: for a business in "Send automatically" mode, answer straight after
  // Meta gets its 200 (the drain cron runs once a day). Best-effort: a failure here is logged
  // and the crm.whatsapp.auto_reply_requested event ingest published retries it; the claim in
  // crm.claim_ai_auto_reply() means the two can never both send.
  const autoReplies = results.flatMap((r) => (r.ok && r.kind === "message" && r.autoReply ? [{ businessId: r.businessId, interactionId: r.interactionId }] : []));
  if (autoReplies.length > 0) {
    after(async () => {
      for (const { businessId, interactionId } of autoReplies) {
        try {
          await processWhatsAppAutoReply(businessId, interactionId);
        } catch (error) {
          console.error("[crm-whatsapp] automatic reply attempt failed; the queued event will retry it", error instanceof Error ? error.message : error);
        }
      }
    });
  }

  // 200 regardless -- same "don't make Meta retry forever over an unmatched account"
  // reasoning as crm-meta's own route.
  return NextResponse.json({ processed: results.filter((r) => r.ok).length });
}
