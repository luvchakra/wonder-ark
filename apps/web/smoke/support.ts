import { test as base } from "@playwright/test";

/**
 * ARK-01: the test site and a version that isn't live yet sit behind the Vercel sign-in. In the
 * release pipeline scripts/smoke.mjs puts GitHub's short-lived identity token in SMOKE_TOKEN.
 * It goes only to the address being checked, never to anything else a page loads. The live
 * site is public and gets no token.
 */
const token = process.env.SMOKE_TOKEN;
const headers: Record<string, string> = token ? { "x-vercel-trusted-oidc-idp-token": token } : {};

export const test = base.extend({
  context: async ({ context, baseURL }, provide) => {
    if (token)
      await context.route(
        (url) => url.origin === new URL(baseURL!).origin,
        (route) => route.continue({ headers: { ...route.request().headers(), ...headers } }),
      );
    await provide(context);
  },
  request: async ({ playwright, baseURL }, provide) => {
    // The checks ask only for paths of the site itself and follow no redirect.
    const request = await playwright.request.newContext({ baseURL, extraHTTPHeaders: headers, maxRedirects: 0 });
    await provide(request);
    await request.dispose();
  },
});
export { expect } from "@playwright/test";
