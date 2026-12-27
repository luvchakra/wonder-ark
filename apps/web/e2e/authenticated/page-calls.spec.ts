import { expect, test } from "@playwright/test";

/**
 * Each call to the server uses up the hosting plan's free CPU time, and next/link made about 20
 * of them for every page view by loading each linked page in advance
 * (docs/ops/vercel-build-slots.md §7). Links now wait until someone points at them.
 */
const slug = process.env.E2E_TEST_BUSINESS_SLUG;

for (const path of ["/dashboard", `/${slug}/crm`, `/${slug}/inventory/dashboard`, `/${slug}/finance/dashboard`])
  test(`${path.replace(`/${slug}`, "")} doesn't load linked pages in advance`, async ({ page }) => {
    test.skip(!slug, "No business to open.");
    const early: string[] = [];
    page.on("request", (request) => {
      const headers = request.headers();
      if (headers["next-router-prefetch"] || headers["next-router-segment-prefetch"]) early.push(new URL(request.url()).pathname);
    });
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    expect(early).toEqual([]);
  });
