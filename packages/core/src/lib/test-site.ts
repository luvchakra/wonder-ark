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
