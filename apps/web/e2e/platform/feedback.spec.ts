import { expect, test } from "@playwright/test";
import { loginAs, watchForErrors } from "../multi-user/support";
import { adminClient, loadTenants } from "../support/tenants";
import { expectAudited, openDialog } from "./support";

/**
 * ADM-FB (PLATFORM-P1-19.1, 19.2): a user sends a complaint from the top bar on a phone, the platform
 * admin reads it, and the admin's switch turns it off for everyone.
 */
test("ADM-FB a complaint is sent, read in the portal, turned off and on again", async ({ page, browser }, testInfo) => {
  test.setTimeout(120_000);
  const errors = watchForErrors(page, testInfo);
  const t = loadTenants();
  const stamp = `e2e-qa ${Date.now()}`;
  const platform = adminClient("platform");
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: { width: 360, height: 740 } });
  const owner = await context.newPage();
  await loginAs(owner, "ownerA");
  const home = `/${t.businesses.A.slug}`;
  const button = owner.getByRole("banner").getByRole("button", { name: "Feedback / complaints" });

  try {
    await owner.goto(home);
    await expect(button).toBeInViewport({ ratio: 1 });
    // The phone menu carries the same button with its word.
    await owner.getByRole("button", { name: "Open menu" }).click();
    await expect(owner.getByRole("navigation").getByText("Feedback / complaints", { exact: true })).toBeInViewport();
    await owner.getByRole("button", { name: "Close menu" }).click();
    const dialog = await openDialog(owner, button);
    await expect(dialog.getByRole("button", { name: "Send feedback" })).toBeDisabled();
    await dialog.getByRole("radio", { name: "Complaint" }).click();
    await dialog.getByLabel("Your complaint").fill(`${stamp} hello`);
    await dialog.getByRole("button", { name: "Send complaint" }).click();
    await expect(owner.getByText("Your complaint was sent.")).toBeVisible();

    await page.goto("/platform/feedback");
    const entry = page.getByRole("listitem").filter({ hasText: `${stamp} hello` });
    await expect(entry).toHaveCount(1);
    await expect(entry).toContainText(t.businesses.A.name);
    await expect(entry).toContainText(home);
    await expect(entry.getByText("Complaint", { exact: true })).toBeVisible();

    // Written before the switch, sent after it: refused, and said so.
    await openDialog(owner, button);
    await owner.getByLabel("Your feedback").fill(`${stamp} too late`);
    const off = await openDialog(page, page.getByRole("button", { name: "Turn off feedback" }));
    await off.getByLabel("Reason (required)").fill(`${stamp} off`);
    await off.getByRole("button", { name: "Turn off" }).click();
    await expect(page.getByRole("button", { name: "Turn on feedback" })).toBeVisible();
    await owner.getByRole("button", { name: "Send feedback" }).click();
    await expect(owner.getByText("Feedback and complaints are turned off right now.")).toBeVisible();
    await owner.goto(home);
    await expect(owner.getByRole("banner")).toBeVisible();
    await expect(button).toHaveCount(0);

    const on = await openDialog(page, page.getByRole("button", { name: "Turn on feedback" }));
    await on.getByLabel("Reason (required)").fill(`${stamp} on`);
    await on.getByRole("button", { name: "Turn on" }).click();
    await expect(page.getByRole("button", { name: "Turn off feedback" })).toBeVisible();
    await owner.goto(home);
    await expect(button).toBeVisible();
    await expectAudited(page, "Feedback", `${stamp} off`);
    errors.assertClean();
  } finally {
    await platform.from("feedback_settings").update({ enabled: true }).eq("id", true);
    await platform.from("user_feedback").delete().like("message", "e2e-qa%");
    await context.close();
  }
});
