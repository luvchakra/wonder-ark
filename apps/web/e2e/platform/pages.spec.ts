import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PLATFORM_NAV_LINKS } from "../../app/platform/platform-nav";
import { loginAs, watchForErrors } from "../multi-user/support";
import { expectNoAppCrash } from "../support/assertions";
import { totp } from "../support/totp";
import { DASHBOARD, enterWrongCode, PLATFORM_SECRET_FILE } from "./support";

/**
 * ADM-01 / ADM-02 (docs/testing/E2E_TEST_PLAN.md): the Platform Administration portal as its
 * admin uses it. SEC-PLAT covers everyone else being turned away.
 */

test("ADM-01 every page in the admin menu opens without errors", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const errors = watchForErrors(page, testInfo);
  for (const { href, label } of PLATFORM_NAV_LINKS) {
    await test.step(label, async () => {
      const response = await page.goto(href);
      expect(response?.status(), href).toBe(200);
      expect(new URL(page.url()).pathname, href).toBe(href);
      await expect(page.getByRole("heading", { level: 1 }), href).toBeVisible();
      await expectNoAppCrash(page);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect.soft(overflow, `${href} scrolls sideways`).toBeLessThanOrEqual(1);
    });
  }
  errors.assertClean();
});

test.describe("signing in again", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("ADM-02 a returning admin needs a current code, and a wrong one is refused", async ({ page }) => {
    await loginAs(page, "platformAdmin");
    await expect(page.getByRole("heading", { name: "Verify your identity" })).toBeVisible();

    const secret = readFileSync(PLATFORM_SECRET_FILE, "utf8");
    await enterWrongCode(page, secret);
    await expect(page.getByRole("heading", { name: DASHBOARD })).toHaveCount(0);

    await page.getByLabel("6-digit code").fill(totp(secret));
    await page.getByRole("button", { name: "Verify and continue" }).click();
    await expect(page.getByRole("heading", { level: 1, name: DASHBOARD })).toBeVisible();
  });
});
