import { expect, test as setup } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { loginAs } from "./multi-user/support";
import { DASHBOARD, enterWrongCode, PLATFORM_AUTH_FILE, PLATFORM_SECRET_FILE } from "./platform/support";
import { totp } from "./support/totp";

/**
 * PLATFORM-P1-18.1 / PLATFORM-P0-18.1: a platform admin's first visit. Signs in through the
 * real form, is sent to set up the authenticator app, and enters the code it would show.
 * The two-factor session is saved for the specs in e2e/platform/.
 */
setup("a platform admin sets up two-factor sign-in", async ({ page }) => {
  await loginAs(page, "platformAdmin");
  await expect(page.getByRole("heading", { name: "Set up two-factor authentication" })).toBeVisible();
  const secret = (await page.getByText(/^[A-Z2-7]{16,}$/).textContent())!.trim();

  // A mistyped code must not replace the code already scanned into the app.
  await enterWrongCode(page, secret);
  await expect(page.getByText(secret)).toBeVisible();
  await page.getByLabel("6-digit code").fill(totp(secret));
  await page.getByRole("button", { name: "Verify and continue" }).click();
  await expect(page.getByRole("heading", { level: 1, name: DASHBOARD })).toBeVisible();

  writeFileSync(PLATFORM_SECRET_FILE, secret, { mode: 0o600 });
  await page.context().storageState({ path: PLATFORM_AUTH_FILE });
});
