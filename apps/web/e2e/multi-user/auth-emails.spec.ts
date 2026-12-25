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
/** Someone else already signed in on the device that opens the links. */
const other = email.replace("e2e-qa-auth-", "e2e-qa-other-");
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

async function count(request: APIRequestContext, subject: string): Promise<number> {
  const found = await (await request.get(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${email} subject:"${subject}"`)}`)).json();
  return found.messages?.length ?? 0;
}

/** The address behind the email's button, as a mail client reads it. */
async function buttonLink(page: Page, html: string, name: string): Promise<string> {
  await page.setContent(html);
  return (await page.getByRole("link", { name, exact: true }).getAttribute("href"))!;
}

/** Who this browser is signed in as, from the session cookie the app reads. */
async function signedInAs(page: Page): Promise<string | undefined> {
  const parts = (await page.context().cookies()).filter((c) => /-auth-token(\.\d+)?$/.test(c.name)).sort((a, b) => a.name.localeCompare(b.name));
  const value = parts.map((c) => decodeURIComponent(c.value)).join("");
  if (!value) return undefined;
  const session = JSON.parse(value.startsWith("base64-") ? Buffer.from(value.slice(7), "base64url").toString() : value);
  return session.user?.email ?? JSON.parse(Buffer.from(session.access_token.split(".")[1], "base64url").toString()).email;
}

test.afterAll(async () => {
  const { data } = await adminClient().auth.admin.listUsers({ perPage: 1000 });
  for (const user of data.users.filter((u) => u.email === email || u.email === other)) await adminClient().auth.admin.deleteUser(user.id);
});

test("the sign-up and password-reset emails are branded and work on another device", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const laptop = await (await browser.newContext()).newPage();
  await laptop.goto("/signup");
  await laptop.getByLabel(/name/i).first().fill("e2e-qa Auth");
  await laptop.getByLabel("Email").fill(email);
  const first = password();
  await laptop.getByLabel("Password", { exact: true }).fill(first);
  await laptop.locator("form:has(#password)").locator('button[type="submit"]').click();
  await expect(laptop).toHaveURL(/\/signup\/check-email/);

  // ARK-43: signing in before confirming says so and sends a new link.
  const signIn = async (page: Page, secret: string, as = email) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(as);
    await page.getByLabel("Password", { exact: true }).fill(secret);
    await page.getByRole("button", { name: "Log In" }).click();
  };
  await signIn(laptop, first);
  await expect(laptop.getByText("Confirm your email first")).toBeVisible();
  await expect(laptop.getByLabel("Email")).toHaveValue(email);
  await laptop.waitForTimeout(1_100); // the local stack allows one email a second
  await laptop.getByRole("button", { name: "Send a new link" }).click();
  await expect(laptop.getByText("a new link is on its way")).toBeVisible();
  await expect.poll(() => count(request, "Confirm your email for WonderArk")).toBe(2);

  const reader = await (await browser.newContext()).newPage();
  const confirm = await emailed(request, "Confirm your email for WonderArk");
  // EMAIL-BRAND-02: nothing for a mail app to ask "show images?" about.
  expect(confirm).toContain("Business in One Place");
  expect(confirm).not.toMatch(/<img/i);
  const phone = await (await browser.newContext()).newPage();
  // ARK-43: the link signs in its own person, even where someone else is signed in.
  const otherPassword = password();
  await adminClient().auth.admin.createUser({ email: other, password: otherPassword, email_confirm: true });
  await signIn(phone, otherPassword, other);
  await expect(phone).not.toHaveURL(/\/login/, { timeout: 30_000 });
  expect(await signedInAs(phone)).toBe(other);
  await phone.goto(await buttonLink(reader, confirm, "Confirm email"));
  await expect(phone).not.toHaveURL(/\/login|error=/);
  await expect(phone).toHaveURL(/\/(dashboard|onboarding|accept|legal)/);
  expect(await signedInAs(phone)).toBe(email);

  // The password works straight after confirming, in the browser that signed up.
  await signIn(laptop, first);
  await expect(laptop).not.toHaveURL(/\/login/, { timeout: 30_000 });
  await laptop.context().clearCookies();

  await laptop.goto("/forgot-password");
  await laptop.getByLabel("Email").fill(email);
  await laptop.locator("form:has(#email)").locator('button[type="submit"]').click();
  await expect(laptop).toHaveURL(/\/forgot-password\/check-email/);

  const reset = await emailed(request, "Reset your WonderArk password");
  const tablet = await (await browser.newContext()).newPage();
  await signIn(tablet, otherPassword, other);
  await expect(tablet).not.toHaveURL(/\/login/, { timeout: 30_000 });
  const resetLink = await buttonLink(reader, reset, "Choose a new password");
  await tablet.goto(resetLink);
  await expect(tablet).toHaveURL(/\/reset-password$/);
  expect(await signedInAs(tablet)).toBe(email);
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
  // Only the link's own password changed.
  await fresh.context().clearCookies();
  await signIn(fresh, otherPassword, other);
  await expect(fresh).not.toHaveURL(/\/login/, { timeout: 30_000 });
});
