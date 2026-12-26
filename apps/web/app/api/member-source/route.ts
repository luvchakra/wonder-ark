import { NextResponse } from "next/server";
import { createClient } from "@cofounderai/core/db/server";
import { recordMemberSource } from "@cofounderai/core/privacy/member-source-record";

/**
 * ARK-84: after someone's first sign-in, their browser tab sends where they came from
 * (components/member-source). Needed for Google, Microsoft and LinkedIn, where the account is
 * made on the way back; an email sign-up sends it with the form instead. Always about the person
 * signed in, never anyone the request names.
 */
export async function POST(request: Request) {
  // JSON only, so another website can't post here with the person's cookies.
  if (!request.headers.get("content-type")?.startsWith("application/json")) return new NextResponse(null, { status: 415 });
  const {
    data: { user },
  } = await (await createClient()).auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const saved = await recordMemberSource(user.id, await request.json().catch(() => null));
  return new NextResponse(null, { status: saved ? 204 : 503 });
}
