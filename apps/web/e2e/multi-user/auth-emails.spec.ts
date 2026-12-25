import { randomBytes } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { adminClient } from "../support/tenants";

/**
 * EMAIL-BRAND-01: sign-up and password reset through the emails Supabase Auth really sends,
 * read from the local stack's mail catcher (never a hosted project). Each link is opened in
 * a browser with no cookies from the one that asked for it, as happens when someone signs up
 * on a laptop and opens the email on a phone.
 */
const MAIL = "http://127.0.0.1:54324";
const email = `e2e-qa-auth-${randomBytes(4).toString("hex")}@e2e.wonderark.test`;
const password = () => `Qa-${randomBytes(9).toString("hex")}`;

async function emailed(request: APIRequestContext, subject: string): Promise<string> {
  let id = "";
  await expect
    .poll(async () => {
      const found = await (await request.get(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${email} subject:"${subject}"`)}`)).json();
      id = found.messages?.[0]?.ID ?? "";
      return id;
    }, { timeout: 20_000 })
    .not.toBe("");
  return (await (await request.get(`${MAIL}/api/v1/message/${id}`)).json()).HTML as string;
}

/** The address behind the email's button, as a mail client reads it. */
async function buttonLink(page: Page, html: string, name: string): Promise<string> {
  await page.setContent(html);
  return (await page.getByRole("link", { name, exact: true }).getAttribute("href"))!;
}

test.afterAll(async () => {
  const { data } = await adminClient().auth.admin.listUsers({ perPage: 1000 });
  const user = data.users.find((u) => u.email === email);
  if (user) await adminClient().auth.admin.deleteUser(user.id);
});

test("the sign-up and password-reset emails are branded and work on another device", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const laptop = await (await browser.newContext()).newPage();
  await laptop.goto("/signup");
  await laptop.getByLabel(/name/i).first().fill("e2e-qa Auth");
  await laptop.getByLabel("Email").fill(email);
  await laptop.getByLabel("Password", { exact: true }).fill(password());
  await laptop.locator("form:has(#password)").locator('button[type="submit"]').click();
  await expect(laptop).toHaveURL(/\/signup\/check-email/);

  const reader = await (await browser.newContext()).newPage();
  const confirm = await emailed(request, "Confirm your email for WonderArk");
  // EMAIL-BRAND-02: nothing for a mail app to ask "show images?" about.
  expect(confirm).toContain("Business in One Place");
  expect(confirm).not.toMatch(/<img/i);
  const phone = await (await browser.newContext()).newPage();
  await phone.goto(await buttonLink(reader, confirm, "Confirm email"));
  await expect(phone).not.toHaveURL(/\/login|error=/);
  await expect(phone).toHaveURL(/\/(dashboard|onboarding|accept|legal)/);

  await laptop.goto("/forgot-password");
  await laptop.getByLabel("Email").fill(email);
  await laptop.locator("form:has(#email)").locator('button[type="submit"]').click();
  await expect(laptop).toHaveURL(/\/forgot-password\/check-email/);

  const reset = await emailed(request, "Reset your WonderArk password");
  const tablet = await (await browser.newContext()).newPage();
  const resetLink = await buttonLink(reader, reset, "Choose a new password");
  await tablet.goto(resetLink);
  await expect(tablet).toHaveURL(/\/reset-password$/);
  const next = password();
  await tablet.getByLabel("New password", { exact: true }).fill(next);
  await tablet.getByLabel("Confirm new password").fill(next);
  await tablet.locator("form:has(#password)").locator('button[type="submit"]').click();
  await expect(tablet).not.toHaveURL(/\/reset-password/);
  expect(await emailed(request, "Your WonderArk password was changed")).toContain(email);

  // The new password signs in, and the used link says it is spent instead of signing anyone in.
  const fresh = await (await browser.newContext()).newPage();
  await fresh.goto(resetLink);
  await expect(fresh).toHaveURL(/\/forgot-password\?error=/);
  await fresh.goto("/login");
  await fresh.getByLabel("Email").fill(email);
  await fresh.getByLabel("Password", { exact: true }).fill(next);
  await fresh.getByRole("button", { name: "Log In" }).click();
  await expect(fresh).not.toHaveURL(/\/login/, { timeout: 30_000 });
});
