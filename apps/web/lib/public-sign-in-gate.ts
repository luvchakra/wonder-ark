import type { SupabaseClient } from "@supabase/supabase-js";
import { SIGN_IN_CLOSED_MESSAGE, isPublicSignInOpenNow } from "@cofounderai/core/auth/public-sign-in";
import { isPlatformAdminEmail } from "@cofounderai/core/rbac/platform-admin-emails";

async function isPlatformAdmin(supabase: SupabaseClient): Promise<boolean> {
  try {
    const { data } = await supabase.auth.getUser();
    if (!data.user) return false;
    if (isPlatformAdminEmail(data.user.email)) return true;
    const { data: superadmin, error } = await supabase.schema("platform").rpc("is_superadmin");
    return !error && superadmin === true;
  } catch {
    return false;
  }
}

/**
 * PLATFORM-P1-21.1: while sign-in shows "Coming soon", a new session is kept only for a
 * platform admin. Decided after the password or provider has been checked, so the answer never
 * tells a stranger whose address is an admin's. Returns why it was refused, or null.
 */
export async function refuseWhileSignInClosed(supabase: SupabaseClient): Promise<string | null> {
  if ((await isPublicSignInOpenNow()) || (await isPlatformAdmin(supabase))) return null;
  await supabase.auth.signOut({ scope: "local" });
  return SIGN_IN_CLOSED_MESSAGE;
}
