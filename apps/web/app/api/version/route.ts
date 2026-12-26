import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** ARK-01: which version answers here, so the release pipeline (docs/ops/releases.md) can tell
 * when the test site or the live site shows the new one. The repository is public, so its
 * commit is no secret. */
export function GET() {
  return NextResponse.json(
    { version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ?? "local" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
