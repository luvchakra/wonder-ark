import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { adminClient } from "../support/tenants";

/**
 * ARK-84: where a new member came from, through the real pages: from the link they opened to the
 * record kept with their account.
 */
const run = randomBytes(4).toString("hex");
const address = (name: string) => `e2e-qa-source-${name}-${run}@e2e.wonderark.test`;
const password = `Qa-${randomBytes(9).toString("hex")}`;

const held = (page: Page) => page.evaluate(() => sessionStorage.getItem("wonderark:member-source"));

async function userId(email: string): Promise<string> {
  const { data } = await adminClient().auth.admin.listUsers({ perPage: 1000 });
  return data.users.find((u) => u.email === email)!.id;
}

async function record(id: string) {
  const { data, error } = await adminClient().schema("platform").from("member_sources").select("source, medium, campaign, landing").eq("user_id", id);
  if (error) throw error;
  return data;
}

async function signIn(page: Page, email: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log In" }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
}

test.afterAll(async () => {
  const { data } = await adminClient().auth.admin.listUsers({ perPage: 1000 });
  for (const user of data.users.filter((u) => u.email?.endsWith(`-${run}@e2e.wonderark.test`))) await adminClient().auth.admin.deleteUser(user.id);
});

test("an email sign-up keeps the link that brought them, and deleting the account deletes it", async ({ page }) => {
  await page.goto("/pricing?utm_source=youtube&utm_medium=video&utm_campaign=wa-p1");
  await expect.poll(() => held(page)).toContain("youtube");
  // A later page, and a later tagged link, in the same tab change nothing.
  await page.goto("/signup?utm_source=reddit");
  const email = address("email");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.locator("form:has(#password)").locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/signup\/check-email/);
  await expect.poll(() => held(page)).toBe("sent");

  const id = await userId(email);
  await expect.poll(() => record(id)).toEqual([{ source: "youtube", medium: "video", campaign: "wa-p1", landing: "/pricing" }]);
  await adminClient().auth.admin.deleteUser(id);
  expect(await record(id)).toEqual([]);
});

test("an account made on the way back from another site keeps the first page's source, once", async ({ page, browser }) => {
  await page.goto("/?utm_source=ig&utm_medium=profile&utm_campaign=bio");
  await expect.poll(() => held(page)).toContain("instagram");
  // As with Google: the tab leaves for another site and comes back, to an account just made.
  await page.goto("about:blank");
  const email = address("return");
  await adminClient().auth.admin.createUser({ email, password, email_confirm: true });
  await page.goto("/login");
  await signIn(page, email);
  const id = await userId(email);
  const first = [{ source: "instagram", medium: "profile", campaign: "bio", landing: "/" }];
  await expect.poll(() => record(id)).toEqual(first);
  await expect.poll(() => held(page)).toBe("sent");

  const again = await (await browser.newContext()).newPage();
  await again.goto("/login?utm_source=reddit");
  await signIn(again, email);
  await expect.poll(() => held(again)).toBe("sent");
  expect(await record(id)).toEqual(first);
});

test("signing in works when the source can't be saved", async ({ page }) => {
  await page.route("**/api/member-source", (route) => route.abort());
  const email = address("down");
  await adminClient().auth.admin.createUser({ email, password, email_confirm: true });
  await page.goto("/login?utm_source=x");
  await signIn(page, email);
  expect(await record(await userId(email))).toEqual([]);
});
