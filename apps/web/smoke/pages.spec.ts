import { expect, test } from "./support";

/** ARK-01: the pages a visitor opens first. Read only: these run against the live site. */
for (const path of ["/", "/login", "/signup", "/forgot-password", "/pricing", "/terms", "/privacy"])
  test(`${path} opens, with a heading and no script error`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe(path);
    await expect(page.locator("h1:visible, h2:visible").first()).toBeVisible();
    expect(errors).toEqual([]);
  });
