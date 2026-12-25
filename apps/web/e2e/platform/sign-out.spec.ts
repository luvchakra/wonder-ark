import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { loginAs } from "../multi-user/support";
import { totp } from "../support/totp";
import { DASHBOARD, PLATFORM_SECRET_FILE } from "./support";

/**
 * ARK-44: signing out of the admin portal always lands on the sign-in page. Signs in afresh:
 * ending the shared admin session would sign out the other specs here.
 */
test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ page }) => {
  await loginAs(page, "platformAdmin");
  await page.getByLabel("6-digit code").fill(totp(readFileSync(PLATFORM_SECRET_FILE, "utf8")));
  await page.getByRole("button", { name: "Verify and continue" }).click();
  await expect(page.getByRole("heading", { level: 1, name: DASHBOARD })).toBeVisible();
});

async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel("Email")).toBeVisible();
}

test("ADM-03 Sign out works on a page left open while a new version goes live", async ({ page }) => {
  await page.goto("/platform/keys");
  // What the new version answers to a button from the old one's page.
  await page.route("**/*", (route) =>
    route.request().headers()["next-action"]
      ? route.fulfill({ status: 409, headers: { "x-nextjs-action-not-found": "1" }, contentType: "text/plain", body: "Server action not found." })
      : route.fallback(),
  );
  await signOut(page);
  await page.goto("/platform/keys");
  await expect(page).toHaveURL(/\/login\?/);
});

test("ADM-04 Sign out works on a page left open after signing out in another tab", async ({ page, context }) => {
  await page.goto("/platform/keys");
  const otherTab = await context.newPage();
  await otherTab.goto("/platform");
  await signOut(otherTab);
  await signOut(page);
});
