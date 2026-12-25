import { createClient } from "@cofounderai/core/db/server";

/**
 * Log Out, everywhere it appears (ARK-44). A plain form post to a fixed address, not a server
 * action: an action belongs to the build that drew the page, so on a tab left open across a
 * deployment it was refused and the person saw "Something went wrong" while still signed in.
 * It also works before the page's script loads, and when another tab has already signed out.
 *
 * Ends this browser's session only. Supabase's default ends every session the person has, so
 * logging out on a phone quietly signed out the laptop, and work in progress there was lost
 * (E2E-DEF-011). Changing or resetting a password still ends the others.
 *
 * POST only, so a link or an image can't sign anyone out; another site's form can't either,
 * because the session cookies are SameSite=Lax.
 */
export async function POST() {
  const supabase = await createClient();
  // The cookies are cleared even when Supabase answers with an error.
  await supabase.auth.signOut({ scope: "local" });
  // 303 turns the POST into a GET. Relative, so it stays on the address it came from.
  return new Response(null, { status: 303, headers: { Location: "/login" } });
}
