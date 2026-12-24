import { expect, type Locator, type Page } from "@playwright/test";
import { loadTenants, QA_PREFIX } from "../support/tenants";
import { totp } from "../support/totp";

/** The saved two-factor session of the seeded platform admin (platform.setup.ts). */
export const PLATFORM_AUTH_FILE = "playwright/.auth/platform-admin.json";
/** Its authenticator secret, for signing in again. */
export const PLATFORM_SECRET_FILE = "playwright/.auth/platform-admin-totp.txt";

/** The portal's first page, reached only with both factors. */
export const DASHBOARD = "Platform Dashboard";

export function platformAdminId(): string {
  return loadTenants().users.platformAdmin.id;
}

/** Enters a code that can't be right, and waits for the refusal and the emptied field. */
export async function enterWrongCode(page: Page, secret: string): Promise<void> {
  const code = page.getByLabel("6-digit code");
  await code.fill(totp(secret) === "000000" ? "111111" : "000000");
  await page.getByRole("button", { name: "Verify and continue" }).click();
  await expect(page.getByText("Invalid TOTP code entered")).toBeVisible();
  await expect(code).toHaveValue("");
}

/** Opens a dialog and returns it. */
export async function openDialog(page: Page, trigger: Locator): Promise<Locator> {
  await trigger.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Every change an admin makes shows in Audit Search with their reason and name. */
export async function expectAudited(page: Page, resource: string, reason: string, times = 1): Promise<void> {
  await page.goto("/platform/audit");
  await page.getByRole("main").getByRole("combobox").nth(1).selectOption({ label: resource });
  const row = page.getByRole("listitem").filter({ hasText: reason });
  await expect(row).toHaveCount(times);
  await expect(row.first()).toContainText(`${QA_PREFIX}-platformAdmin`);
}
