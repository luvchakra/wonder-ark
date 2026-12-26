import { after, NextResponse } from "next/server";
import { reportCrash } from "@cofounderai/core/admin/crash-alerts";
import { platformKey } from "@cofounderai/core/admin/platform-key-store";
import { readAuthEmail, sendAuthEmail, signedByAuth } from "@cofounderai/core/email/auth-email";
import type { SendResult } from "@cofounderai/core/email/smtp";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Supabase gives the hook 5 seconds, network included; past that the sign-up itself fails and
 * the emailed link is dead. */
const ANSWER_WITHIN_MS = 3_000;

/** What is left of that time, counted from when Supabase signed the request and not from when
 * this code began: a server that has to start first can use up most of it (seen on live). */
function timeLeft(headers: Headers): number {
  const sentAt = Number(headers.get("webhook-timestamp")) * 1000;
  return Math.min(ANSWER_WITHIN_MS, Math.max(0, sentAt + ANSWER_WITHIN_MS - Date.now()));
}

/**
 * ARK-83: Supabase Auth's Send Email Hook. It hands over each account email (sign-up, password
 * reset...) for WonderArk to write and send. Only Supabase can call it (`signedByAuth`).
 *
 * A mail server can take longer than Supabase waits. So a failure known in time is returned,
 * and the person is told; otherwise the answer is "accepted" and the send finishes after it,
 * with a late failure recorded and emailed to operators, since nobody else hears of it. Never 429 or 503: Supabase would call again and could send twice.
 */
export async function POST(request: Request) {
  const body = await request.text();
  if (!signedByAuth(request.headers, body, await platformKey("AUTH_EMAIL_HOOK_SECRET"))) {
    return refuse(401, "Not signed by Supabase Auth.");
  }
  const payload = readAuthEmail(body);
  if (!payload) return refuse(400, "Unexpected payload.");

  const kind = payload.email_data.email_action_type;
  const sending = sendAuthEmail(payload).catch((): SendResult => ({ status: "failed", reason: "The email could not be prepared." }));
  const early = await Promise.race([sending, new Promise<null>((resolve) => setTimeout(resolve, timeLeft(request.headers), null))]);

  if (early === null) {
    after(async () => report(kind, await sending));
    return NextResponse.json({});
  }
  after(() => report(kind, early));
  return early.status === "failed" ? refuse(500, "The email couldn't be sent. Try again in a few minutes.") : NextResponse.json({});
}

/** Logs how each email ended, with the mail server's Message-ID so a missing one can be traced.
 * One that didn't go out is also raised as an alert (Platform Admin, System Health, and
 * an email to operators). The kind and the reason only: never the address, the link or the code. */
async function report(kind: string, result: SendResult) {
  if (result.status === "sent") {
    console.info(`[auth-email] ${kind.slice(0, 60)}: accepted by the mail server, ${result.messageId ?? "no Message-ID"}`);
    return;
  }
  const text = `${kind.slice(0, 60)}: ${result.status}. ${result.reason}`;
  console.error(`[auth-email] ${text}`);
  const error = new Error(text);
  error.name = "AccountEmailNotSent";
  await reportCrash({ source: "server", error, route: "/api/webhooks/auth-email", routeType: "route" });
}

function refuse(status: number, message: string) {
  return NextResponse.json({ error: { http_code: status, message } }, { status });
}
