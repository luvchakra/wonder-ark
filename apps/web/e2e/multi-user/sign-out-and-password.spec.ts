import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { expect, test, type Page } from "@playwright/test";
import { openSidebar } from "../support/sidebar";
import { adminClient, loadTenants, QA_PREFIX, userClient } from "../support/tenants";

/**
 * ARK-44 and ARK-45: Log Out right after signing in, and changing the password while signed
 * in. Both use throwaway people with no business yet, as someone who has just signed up is.
 */
const password = `Qa-${randomBytes(12).toString("hex")}!`;
const created: string[] = [];

async function newPerson(name: string): Promise<string> {
  const email = `${QA_PREFIX}-${name}-${randomBytes(4).toString("hex")}@e2e.wonderark.test`;
  const { data, error } = await adminClient().auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  created.push(data.user.id);
  return email;
}

async function signIn(page: Page, origin: string, email: string, withPassword = password) {
  await page.goto(`${origin}/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(withPassword);
  await page.getByRole("button", { name: "Log In" }).click();
  await page.waitForURL(/\/dashboard/, { timeout: 30_000 });
}

async function logOut(page: Page) {
  await openSidebar(page);
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("button", { name: "Log Out" }).click();
  await expect(page).toHaveURL(/\/login$/, { timeout: 15_000 });
}

test.afterAll(async () => {
  for (const id of created) await adminClient().auth.admin.deleteUser(id);
});

/**
 * The live site gives each organization its own address and keeps the main one for signing in
 * (BASE_APP_HOST, ORG_ADDRESS_REQUIRED). The app under test runs without those, which is how
 * Log Out could be broken on live with every test green, so this starts the same build with
 * them on.
 */
test.describe("with organization addresses on, set up as on the live site", () => {
  let server: ChildProcess | undefined;
  let origin = "";

  test.beforeAll(async () => {
    test.skip(!existsSync(".next/BUILD_ID"), "needs a production build (npm run build)");
    const port = await new Promise<number>((resolve, reject) => {
      const probe = createServer().once("error", reject);
      probe.listen(0, () => {
        const address = probe.address();
        probe.close(() => resolve(typeof address === "object" && address ? address.port : 0));
      });
    });
    origin = `http://localhost:${port}`;
    server = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "-p", String(port)], {
      env: { ...process.env, NODE_ENV: "production", BASE_APP_HOST: "localhost", ORG_ADDRESS_REQUIRED: "true" },
      stdio: "ignore",
    });
    await expect.poll(async () => (await fetch(`${origin}/login`).catch(() => null))?.status, { timeout: 25_000 }).toBe(200);
  });
  test.afterAll(() => {
    server?.kill();
  });

  test("Log Out works on the main address straight after signing in, without a refresh", async ({ page }) => {
    await signIn(page, origin, await newPerson("main-address"));
    await logOut(page);
    await page.goto(`${origin}/dashboard/organizations`);
    await expect(page).toHaveURL(/\/login$/);
  });

  test("Log Out works on an organization's own address", async ({ page }) => {
    const t = loadTenants();
    const own = origin.replace("//", `//${t.businesses.A.slug}.`);
    await page.goto(`${own}/login`);
    await page.getByLabel("Email").fill(t.users.logoutA.email);
    await page.getByLabel("Password", { exact: true }).fill(t.password);
    await page.getByRole("button", { name: "Log In" }).click();
    // A quick machine is already past the address's front door, on the first module's page.
    await expect(page).toHaveURL((url) => url.origin === own && url.pathname !== "/login", { timeout: 30_000 });
    await page.waitForLoadState("networkidle");
    // ARK-56: after sign-in the server fetches the next page itself. `next start` always does
    // that on the main address, so the hop back here loses the new session and the sign-in form
    // comes back. Vercel does it on this address, so live isn't affected. Load the page afresh.
    await page.goto(`${own}/`);
    await logOut(page);
    await page.goto(`${own}/`);
    await expect(page).toHaveURL(`${own}/login`);
  });
});

test("a signed-in person changes their password", async ({ page }) => {
  const email = await newPerson("password");
  const next = `Qa-${randomBytes(12).toString("hex")}!`;
  await signIn(page, "", email);
  const otherDevice = (await userClient(email, password)).client;

  await page.goto("/dashboard/settings/profile");
  await page.getByRole("button", { name: "Change password" }).click();
  const change = async (current: string) => {
    await page.getByLabel("Current password", { exact: true }).fill(current);
    await page.getByLabel("New password", { exact: true }).fill(next);
    await page.getByLabel("Confirm new password", { exact: true }).fill(next);
    await page.getByRole("button", { name: "Save new password" }).click();
  };
  await change("not-the-password");
  await expect(page.getByText("That isn't your current password.")).toBeVisible();
  await change(password);
  await expect(page.getByText("Password changed. Your other devices are signed out.")).toBeVisible();

  // This browser stays signed in; the other device doesn't.
  await page.reload();
  await expect(page).toHaveURL(/\/dashboard\/settings\/profile$/);
  expect((await otherDevice.auth.refreshSession()).error).not.toBeNull();

  // The old password is refused and the new one works.
  await logOut(page);
  await expect(userClient(email, password)).rejects.toThrow();
  await signIn(page, "", email, next);
});
