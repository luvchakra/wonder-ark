import { NextResponse } from "next/server";
import { createAdminClient } from "@cofounderai/core/db/admin";

export const dynamic = "force-dynamic";

/** ARK-01: whether this version reaches its database, for the release pipeline's read-only checks
 * (apps/web/smoke). The public pages hide a database failure from visitors, so they can't
 * tell. It reads one row of the module catalogue and says only yes or no, never the error. */
export async function GET() {
  let ok = false;
  try {
    const { data, error } = await createAdminClient({ schema: "core" }).from("modules").select("key").limit(1);
    ok = !error && (data?.length ?? 0) > 0;
  } catch {
    // Not configured: the same answer as not reachable.
  }
  return NextResponse.json(
    { database: ok ? "ok" : "unavailable" },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
