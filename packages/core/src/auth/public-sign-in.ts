import { unstable_cache } from "next/cache";
import { createAdminClient } from "../db/admin";

/**
 * PLATFORM-P1-21.1: whether people can sign up and sign in, or see "Coming soon".
 *
 * One `platform.feature_flags` row, changed by a superadmin at /platform/sign-in. No row
 * means "Coming soon", and so does a row that can't be read: opening is a decision someone
 * makes, never what a failure falls back to. Platform admins get in either way
 * (apps/web/lib/public-sign-in-gate.ts).
 *
 * The database refuses new accounts and sessions too, for anyone who skips these pages and
 * calls the sign-in service directly (20261228160000_platform_public_sign_in.sql). It does so
 * only once the row exists and is off, so running that migration changes nothing by itself.
 */
export const PUBLIC_SIGN_IN_KEY = "public_sign_in";
export const PUBLIC_SIGN_IN_CACHE_TAG = "public-sign-in";
export const SIGN_IN_CLOSED_MESSAGE = "Coming soon. Sign-in and sign-up aren't open yet.";

const READ_TIMEOUT_MS = 3_000;

async function readOpen(): Promise<boolean> {
  const { data, error } = await createAdminClient({ schema: "platform" })
    .from("feature_flags")
    .select("enabled, effective_from, effective_to")
    .eq("feature_key", PUBLIC_SIGN_IN_KEY)
    .abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS))
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data?.enabled) return false;
  const now = Date.now();
  return !(data.effective_from && now < Date.parse(data.effective_from)) && !(data.effective_to && now > Date.parse(data.effective_to));
}

async function orClosed(read: () => Promise<boolean>): Promise<boolean> {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL) return false;
  try {
    return await read().catch(read); // One blip shouldn't close the door on a saved page.
  } catch (error) {
    console.error("Sign-in switch unavailable, showing Coming soon:", error instanceof Error ? error.message : "read failed");
    return false;
  }
}

// Keyed by build, like the brand (brand/load.ts): a build starts with the last one's cache.
const readCached = unstable_cache(readOpen, [PUBLIC_SIGN_IN_CACHE_TAG, process.env.WONDERARK_BUILT_AT ?? ""], {
  tags: [PUBLIC_SIGN_IN_CACHE_TAG],
  revalidate: 3600,
});

/** For the public pages, which are saved copies. Changing the switch refreshes them. */
export const isPublicSignInOpen = (): Promise<boolean> => orClosed(readCached);

/** Straight from the database, for the server actions that decide. */
export const isPublicSignInOpenNow = (): Promise<boolean> => orClosed(readOpen);
