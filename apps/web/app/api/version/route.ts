import { NextResponse } from "next/server";

export const dynamic = "force-static";

/** ARK-01: which version answers here, so the release pipeline (docs/ops/releases.md) can tell
 * when the test site or the live site shows the new one. The repository is public, so its
 * commit is no secret. Written once per build: every version has its own saved copies, so the
 * release's repeated asking costs no server time. */
export function GET() {
  return NextResponse.json({ version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ?? "local" });
}
