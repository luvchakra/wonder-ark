import { expect } from "@playwright/test";
import { test } from "../support/test";

/**
 * RBAC-27 / RBAC-36 -- an invitation link opened signed out reveals nothing about the
 * business; it only offers to sign in or sign up (the token then rides in an httpOnly
 * cookie, never in a URL).
 */
test.describe("Invitation link (signed out)", () => {
  test("offers sign-in and sign-up without revealing the business", async ({ page }) => {
    const response = await page.goto("/invite/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "You've been invited" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in to accept" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create an account" })).toBeVisible();
  });

  test("continuing to sign in keeps the token out of the URL", async ({ page, browserName }) => {
    const path = "/invite/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/continue?to=login";
    const redirect = await page.request.get(path, { maxRedirects: 0 });
    const setCookie = redirect.headersArray().find((h) => h.name.toLowerCase() === "set-cookie" && h.value.startsWith("wa_pending_invite="));
    expect(setCookie?.value).toMatch(/;\s*HttpOnly/i);

    await page.goto(path);
    await expect(page).toHaveURL(/\/login$/);
    // The cookie is Secure, and WebKit, unlike the others, won't store a Secure cookie from
    // http://localhost, where this suite serves the app. Over https, as deployed, it does.
    if (browserName === "webkit" && new URL(page.url()).protocol === "http:") return;
    const cookies = await page.context().cookies();
    const invite = cookies.find((c) => c.name === "wa_pending_invite");
    expect(invite?.httpOnly).toBe(true);
  });
});
