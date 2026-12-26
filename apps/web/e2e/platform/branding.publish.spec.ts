import { expect, test } from "@playwright/test";
import { loginAs } from "../multi-user/support";
import { adminClient, loadTenants } from "../support/tenants";

/**
 * ADM-BRAND (BRAND-14): a platform admin gives the product another name, logo, icon and
 * colours, and every kind of page follows: prerendered, signed-out, signed-in and in the
 * portal. Runs on its own (playwright.config.ts), because it renames the app for everyone.
 */
const PICTURE = { name: "logo.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100"><rect width="400" height="100" fill="#7c3aed"/></svg>') };

test("ADM-BRAND a new name, logo, icon and colours reach every page", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const platform = adminClient("platform");
  const { data: before } = await platform.from("branding").select("*").eq("id", true).single();
  const slug = loadTenants().businesses.A.slug;
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const visitor = await context.newPage();

  try {
    await visitor.goto("/");
    await expect(visitor).toHaveTitle(/WonderArk/);

    await page.goto("/platform/branding");
    await page.getByLabel("Main color", { exact: true }).fill("#ffee00");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText(/white button text wouldn't be readable/)).toBeVisible();

    await page.getByLabel("Name", { exact: true }).fill("NorthWind");
    await page.getByLabel("Tagline").fill("Runs itself");
    await page.getByLabel("Main color", { exact: true }).fill("#7c3aed");
    await page.locator("#logoUrl-file").setInputFiles(PICTURE);
    await expect(page.getByAltText("Logo preview")).toBeVisible();
    await page.locator("#faviconUrl-file").setInputFiles(PICTURE);
    await expect(page.getByAltText("Icon preview")).toBeVisible();
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Unpublished draft")).toBeVisible();

    // A draft changes nothing for anybody.
    await visitor.goto("/");
    await expect(visitor).toHaveTitle(/WonderArk/);

    await page.getByRole("button", { name: "Publish" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Publish" }).click();
    await expect(page.getByText("NorthWind Platform Administration")).toBeVisible();

    const nowhere = async (path: string) => {
      await visitor.goto(path);
      await expect(visitor).toHaveTitle(/NorthWind/);
      expect(await visitor.locator("body").innerText(), path).not.toMatch(/WonderArk\b/);
      expect(await visitor.content(), path).not.toMatch(/WonderArk\b/);
    };
    for (const path of ["/", "/login", "/signup", "/terms", "/privacy", "/pricing"]) await nowhere(path);
    await expect(visitor.locator('header img[data-logo-variant="horizontal"]')).toHaveAttribute("src", /platform-brand\/logo-/);
    await expect(visitor.locator('link[rel="icon"]')).toHaveAttribute("href", /platform-brand\/icon-/);
    expect(await visitor.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--brand-blue-action").trim())).toBe("#7c3aed");

    const manifest = await (await visitor.request.get("/manifest.webmanifest")).json();
    expect(manifest).toMatchObject({ name: "NorthWind — Runs itself", short_name: "NorthWind" });
    expect((await visitor.request.get("/favicon.ico")).url()).toContain("platform-brand/icon-");
    expect((await visitor.request.get("/api/brand/share-image")).headers()["content-type"]).toContain("image/png");

    await loginAs(visitor, "ownerA");
    for (const path of [`/${slug}`, `/${slug}/crm/dashboard`, `/${slug}/discovery/dashboard`, `/${slug}/finance/dashboard`, "/help", "/help/getting-started"]) await nowhere(path);
  } finally {
    const values = { ...before!, id: undefined };
    await platform.from("branding").update(values).eq("id", true);
    await context.close();
    // The restore went round the app, so publish it through the app to clear its caches.
    await page.goto("/platform/branding");
    await page.getByRole("button", { name: "Save draft" }).click();
    await page.getByRole("button", { name: "Publish" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Publish" }).click();
    await expect(page.getByText("WonderArk Platform Administration")).toBeVisible();
  }
});
