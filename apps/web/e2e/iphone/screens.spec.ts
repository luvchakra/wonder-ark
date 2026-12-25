import { readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { watchForErrors } from "../multi-user/support";
import { getTestBusinessSlug } from "../support/business";

/**
 * ARK-40: every signed-in business page in Safari's engine at iPhone size. The list is read
 * from the app folder, so a new page is covered the night it lands. Pages that need a record
 * id in the URL are left to the specs that create one. This is WebKit on Linux, not iOS: it
 * can't show the on-screen keyboard, the iOS date wheel or the notch.
 */
const APP = join(process.cwd(), "app/(dashboard)/[businessSlug]");

function staticPages(dir = APP, path = ""): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isFile()) return entry.name === "page.tsx" ? [path || "/"] : [];
    if (!entry.isDirectory() || /^[[_@]/.test(entry.name)) return [];
    // "(group)" folders don't appear in the URL.
    return staticPages(join(dir, entry.name), entry.name.startsWith("(") ? path : `${path}/${entry.name}`);
  });
}

const pages = [...new Set(staticPages())].sort();
const sections = [...new Set(pages.map((path) => path.split("/")[1]))];

test("the page list is read from the app folder", () => {
  expect(pages).toEqual(expect.arrayContaining(["/discovery/dashboard", "/inventory/products", "/service/jobs", "/crm/leads", "/finance/accounts"]));
});

for (const section of sections) {
  test(`every ${section || "business home"} page fits an iPhone screen and loads cleanly`, async ({ page: first, context }, testInfo) => {
    const own = pages.filter((path) => path.split("/")[1] === section);
    test.setTimeout(60_000 + own.length * 15_000);
    const slug = await getTestBusinessSlug(first);
    const problems: string[] = [];
    for (const path of own) {
      // A fresh tab per page, as in multi-user/quality.spec.ts: leaving a page while it is
      // still starting up reports errors against the next one.
      const page = await context.newPage();
      const errors = watchForErrors(page, testInfo);
      const response = await page.goto(`/${slug}${path === "/" ? "" : path}`);
      await page.waitForLoadState("networkidle").catch(() => undefined);
      if (!response || response.status() >= 400) problems.push(`${path}: HTTP ${response?.status()}`);
      const found = await page.evaluate(() => ({
        signedOut: location.pathname === "/login",
        crashed: /Something went wrong|An unexpected error occurred/.test(document.body.innerText),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        small: [...document.querySelectorAll<HTMLElement>("input, select, textarea")]
          .filter((el) => !/^(hidden|checkbox|radio|file|submit|button|range|color)$/.test(el.getAttribute("type") ?? ""))
          .filter((el) => el.getBoundingClientRect().width > 1 && parseFloat(getComputedStyle(el).fontSize) < 16)
          .map((el) => el.getAttribute("name") ?? el.id),
      }));
      if (found.signedOut) problems.push(`${path}: signed out`);
      if (found.crashed) problems.push(`${path}: shows the error page`);
      if (found.overflow > 1) problems.push(`${path}: scrolls sideways by ${found.overflow}px`);
      // iOS zooms the page in when a field with text under 16px is tapped, and leaves it zoomed.
      if (found.small.length > 0) problems.push(`${path}: fields iOS zooms into: ${found.small.join(", ")}`);
      try {
        errors.assertClean();
      } catch (error) {
        problems.push(`${path}: ${String((error as Error).message).slice(0, 1500)}`);
      }
      await page.close();
    }
    expect(problems).toEqual([]);
  });
}

test("a tap on the menu button before the page's script has loaded still opens the menu", async ({ page }) => {
  // ARK-41: hold every script back, tap, then let them through.
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/_next\/static\/.*\.js/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/dashboard", { waitUntil: "commit" });
  const nav = page.locator('nav[aria-label="Main"]');
  await page.getByRole("button", { name: "Open sidebar" }).tap();
  await expect(nav).toBeHidden();
  release();
  await expect(nav).toBeVisible();
});

test("dates typed into a form in Safari are saved and shown again", async ({ page }) => {
  // Writes a campaign, so only into the suite's own throwaway business.
  test.skip(process.env.E2E_SELF_PROVISION !== "1", "Needs the seeded e2e-qa business");
  const root = `/${await getTestBusinessSlug(page)}/discovery/marketing/campaigns`;
  await page.goto(`${root}/new`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Campaign name", { exact: true }).fill("e2e-qa iPhone dates");
  await page.getByLabel("Objective", { exact: true }).selectOption("lead_generation");
  await page.getByLabel("Channel", { exact: true }).selectOption("linkedin");
  await page.getByLabel("Start date", { exact: true }).fill("2027-02-28");
  await page.getByLabel("End date", { exact: true }).fill("2027-03-31");
  await page.getByRole("button", { name: "Save as draft" }).tap();
  await page.waitForURL(/\/campaigns\/[0-9a-f-]{36}$/);

  await page.goto(`${new URL(page.url()).pathname}/edit`);
  await expect(page.getByLabel("Start date", { exact: true })).toHaveValue("2027-02-28");
  await expect(page.getByLabel("End date", { exact: true })).toHaveValue("2027-03-31");
});
