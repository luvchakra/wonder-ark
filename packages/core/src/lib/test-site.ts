/**
 * ARK-01: the test site (docs/ops/test-environment.md) is a Vercel preview deployment on
 * its own database. Vercel sets VERCEL_ENV itself, so any preview counts, and nobody has to
 * remember a switch for the guard below to be on.
 */
export function isTestSite(env: Record<string, string | undefined> = process.env): boolean {
  return env.VERCEL_ENV === "preview";
}

/** Why an email, message or public reply was not sent. Checked in the functions that hand it
 * to the outside provider, so no feature, job or saved credential can get round it. */
export const TEST_SITE_NOT_SENT = "This is the test site, so nothing was sent.";

const LIVE_DATABASE = "jazdtomcgqjxjueedmck";

/** Stops the build of a test site that would run on the live database. Called by
 * next.config.ts, so it holds however the build was started (docs/ops/releases.md). */
export function assertTestSiteDatabase(env: Record<string, string | undefined> = process.env): void {
  if (!isTestSite(env)) return;
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url || url.includes(LIVE_DATABASE)) {
    throw new Error("Vercel's Preview setting NEXT_PUBLIC_SUPABASE_URL isn't the test database's address, so the test site wasn't built.");
  }
}
