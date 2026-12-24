import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getCurrentAccount } from "@cofounderai/module-discovery/lib/tenancy/queries";

/**
 * Who is signed in and their account, or a redirect to the sign-in page.
 *
 * The session is checked first, on its own: a signed-out request may not read `core` at all,
 * so loading the account alongside it threw "permission denied for schema core" before the
 * redirect could run, and the visitor saw the error page. The proxy turns most signed-out
 * visitors away earlier, but its matcher skips image-like addresses. getClaims() verifies the
 * token's signature locally (packages/core/src/db/middleware.ts), so this wait is short.
 */
export async function requireSignedInAccount(supabase: SupabaseClient) {
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims;
  if (!user) redirect("/login");
  return { user, account: await getCurrentAccount() };
}
