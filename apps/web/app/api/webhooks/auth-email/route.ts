import { after, NextResponse } from "next/server";
import { platformKey } from "@cofounderai/core/admin/platform-key-store";
import { readAuthEmail, sendAuthEmail, signedByAuth } from "@cofounderai/core/email/auth-email";
import type { SendResult } from "@cofounderai/core/email/smtp";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Supabase gives the hook 5 seconds, network included; past that the sign-up itself fails. */
const ANSWER_WITHIN_MS = 3_500;

/**
 * ARK-83: Supabase Auth's Send Email Hook. It hands over each account email (sign-up, password
 * reset...) for WonderArk to write and send. Only Supabase can call it (`signedByAuth`).
 *
 * A mail server can take longer than Supabase waits. So a failure known in time is returned,
 * and the person is told; otherwise the answer is "accepted" and the send finishes after it,
 * with a late failure logged. Never 429 or 503: Supabase would call again and could send twice.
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
  const early = await Promise.race([sending, new Promise<null>((resolve) => setTimeout(resolve, ANSWER_WITHIN_MS, null))]);

  if (early === null) {
    after(async () => report(kind, await sending));
    return NextResponse.json({});
  }
  report(kind, early);
  return early.status === "failed" ? refuse(500, "The email couldn't be sent. Try again in a few minutes.") : NextResponse.json({});
}

/** The kind and the reason only: never the address, the link or the code. */
function report(kind: string, result: SendResult) {
  if (result.status !== "sent") console.error(`[auth-email] ${kind.slice(0, 60)}: ${result.status}. ${result.reason}`);
}

function refuse(status: number, message: string) {
  return NextResponse.json({ error: { http_code: status, message } }, { status });
}
