import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { adminClient } from "../support/tenants";

/**
 * ARK-43: deleting your own account, and what a device whose session was ended elsewhere shows.
 * Uses accounts of its own, made and removed here.
 */
const tag = randomBytes(4).toString("hex");
const email = `e2e-qa-delete-${tag}@e2e.wonderark.test`;
const password = `Qa-${randomBytes(9).toString("hex")}`;

const signIn = async (page: Page, secret = password) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(secret);
  await page.getByRole("button", { name: "Log In" }).click();
};

test.beforeAll(async () => {
  await adminClient().auth.admin.createUser({ email, password, email_confirm: true });
});
test.afterAll(async () => {
  const { data } = await adminClient().auth.admin.listUsers({ perPage: 1000 });
  for (const user of data.users.filter((u) => u.email === email)) await adminClient().auth.admin.deleteUser(user.id);
});

test("a device signed out from elsewhere is asked to sign in, then the account can be deleted", async ({ browser }) => {
  test.setTimeout(120_000);
  const old = await (await browser.newContext()).newPage();
  const idle = await (await browser.newContext()).newPage();
  const here = await (await browser.newContext()).newPage();
  for (const page of [old, idle, here]) {
    await signIn(page);
    await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
    await page.goto("/dashboard/settings/profile");
    await expect(page.getByRole("heading", { name: "Profile", exact: true })).toBeVisible();
  }

  const next = `${password}x`;
  await here.getByRole("button", { name: "Change password" }).click();
  await here.getByLabel("Current password").fill(password);
  await here.getByLabel("New password", { exact: true }).fill(next);
  await here.getByLabel("Confirm new password").fill(next);
  await here.getByRole("button", { name: "Save new password" }).click();
  await expect(here.getByText("Your other devices are signed out.")).toBeVisible();

  // Pressing Save on a page left open, and reloading one, both lead to sign-in.
  await old.getByRole("button", { name: "Edit" }).click();
  await old.getByRole("button", { name: "Save", exact: true }).click();
  await expect(old).toHaveURL(/\/login/);
  await expect(old.getByRole("button", { name: "Log In" })).toBeVisible();
  await idle.reload();
  await expect(idle).toHaveURL(/\/login/);
  await expect(idle.getByRole("button", { name: "Log In" })).toBeVisible();

  await here.getByRole("button", { name: "Delete account" }).click();
  await here.getByLabel("Your password").fill("not-the-password");
  await here.getByRole("button", { name: "Delete my account" }).click();
  await expect(here.getByText("That isn't your password.")).toBeVisible();
  await here.getByLabel("Your password").fill(next);
  await here.getByRole("button", { name: "Delete my account" }).click();
  await expect(here.getByText("Your account was deleted.")).toBeVisible({ timeout: 30_000 });
  await here.goto("/dashboard");
  await expect(here).toHaveURL(/\/login/);
  await signIn(here, next);
  await expect(here.getByText("That email and password don't match")).toBeVisible();
});
