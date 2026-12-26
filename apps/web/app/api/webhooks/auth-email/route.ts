import { NextResponse } from "next/server";
import { reportCrash } from "@cofounderai/core/admin/crash-alerts";
import { claimAuthEmail, finishAuthEmail, readAuthEmail, sendAuthEmail, type AuthEmailPayload } from "@cofounderai/core/email/auth-email";
import type { SendResult } from "@cofounderai/core/email/smtp";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Waits before a second and a third try. None starts after this long, so the last can finish. */
const RETRY_AFTER_MS = [2_000, 8_000];
const LAST_TRY_STARTS_MS = 25_000;

/**
 * ARK-83: sends one account email (sign-up, password reset...) that Supabase Auth asked for. The
 * database posts it here (platform.queue_auth_email) and nobody waits for the answer, so how it
 * ended is noted on its platform.auth_emails row, and a failure is raised to operators.
 */
export async function POST(request: Request) {
  const id = request.headers.get("x-auth-email-id");
  const body = await request.text();
  if (!id || !(await claimAuthEmail(id, body))) return NextResponse.json({ error: "Not an email Supabase Auth asked for." }, { status: 401 });

  const payload = readAuthEmail(body);
  const result: SendResult = payload
    ? await sendWithRetries(payload)
    : { status: "failed", reason: "Unexpected content from Supabase Auth." };
  if (result.status !== "sent") await alertOperators(payload?.email_data.email_action_type ?? "unknown", result.reason);
  await finishAuthEmail(id, result);
  return NextResponse.json({ status: result.status });
}

/** Tries again only after "failed", which proves the email didn't go. "unknown" may have gone, and
 * a second email would carry the same link, so it is left to the person to ask again. */
async function sendWithRetries(payload: AuthEmailPayload): Promise<SendResult> {
  const began = Date.now();
  const send = () => sendAuthEmail(payload).catch((): SendResult => ({ status: "failed", reason: "The email could not be prepared." }));
  let result = await send();
  for (const wait of RETRY_AFTER_MS) {
    if (result.status !== "failed" || Date.now() + wait - began > LAST_TRY_STARTS_MS) break;
    await new Promise((resolve) => setTimeout(resolve, wait));
    result = await send();
  }
  return result;
}

/** The kind and the reason only: never the address, the link or the code. */
async function alertOperators(kind: string, reason: string) {
  const error = new Error(`${kind.slice(0, 60)}: ${reason}`);
  error.name = "AccountEmailNotSent";
  console.error(`[auth-email] ${error.message}`);
  await reportCrash({ source: "server", error, route: "/api/webhooks/auth-email", routeType: "route" });
}
