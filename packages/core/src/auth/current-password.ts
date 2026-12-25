import { createClient } from "@supabase/supabase-js";

/**
 * ARK-45: whether `password` is this person's current one. Supabase only answers that by
 * signing in, so this uses a client of its own that keeps nothing: the person's session and
 * cookies are untouched, and the session the check opened is closed again.
 *
 * Server-only. Supabase's sign-in rate limit applies, and is reported as an error, never as
 * a wrong password.
 */
export async function isCurrentPassword(
  email: string,
  password: string,
): Promise<{ matches: boolean } | { error: string }> {
  const probe = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { error } = await probe.auth.signInWithPassword({ email, password });
  if (!error) {
    await probe.auth.signOut({ scope: "local" });
    return { matches: true };
  }
  return error.code === "invalid_credentials" ? { matches: false } : { error: error.message };
}
