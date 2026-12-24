import { expect, test } from "@playwright/test";
import { loginAs, watchForErrors } from "../multi-user/support";
import { adminClient, loadTenants } from "../support/tenants";
import { expectAudited, openDialog } from "./support";

/** ADM-PLAN (PLATFORM-P0-04): a plan from creation to what a customer sees. */

// Keys take lowercase letters, digits and underscores.
const KEY = `e2e_qa_${Date.now()}`;
const NAME = `Growth ${KEY}`;

test.afterAll(async () => {
  const { error } = await adminClient("platform").from("plans").delete().eq("key", KEY);
  expect(error).toBeNull();
});

test("ADM-PLAN an admin creates, edits and fills a plan, and customers see it", async ({ page, browser }, testInfo) => {
  test.setTimeout(120_000);
  const errors = watchForErrors(page, testInfo);
  const main = page.getByRole("main");
  const row = main.getByRole("row").filter({ hasText: KEY });

  await test.step("a plan without a reason is refused, with one it is created", async () => {
    await page.goto("/platform/plans");
    const dialog = await openDialog(page, page.getByRole("button", { name: "Add plan" }));
    await dialog.getByLabel("Key").fill(KEY);
    await dialog.getByLabel("Name").fill(NAME);
    await dialog.getByLabel("Price").fill("499");
    await dialog.getByLabel("Status").selectOption("active");
    await dialog.getByRole("button", { name: "Create plan" }).click();
    await expect(dialog.getByRole("alert")).toHaveText(/reason/i);
    await dialog.getByLabel("Reason (required)").fill(`${KEY} new plan`);
    await dialog.getByRole("button", { name: "Create plan" }).click();
    await expect(page.getByText("Plan created.")).toBeVisible();
    await expect(row).toContainText("INR 499 / month");
    await expect(row).toContainText("active");
  });

  await test.step("the same key can't be used twice", async () => {
    const dialog = await openDialog(page, page.getByRole("button", { name: "Add plan" }));
    await dialog.getByLabel("Key").fill(KEY);
    await dialog.getByLabel("Name").fill("Another");
    await dialog.getByLabel("Reason (required)").fill("duplicate");
    await dialog.getByRole("button", { name: "Create plan" }).click();
    await expect(dialog.getByText("A plan with this key already exists.")).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
  });

  await test.step("its price can be changed, its key can't", async () => {
    const dialog = await openDialog(page, row.getByRole("button", { name: "Edit" }));
    await expect(dialog.getByLabel("Key")).toBeDisabled();
    await dialog.getByLabel("Price").fill("599");
    await dialog.getByLabel("Reason (required)").fill(`${KEY} new price`);
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Plan updated.")).toBeVisible();
    await expect(row).toContainText("INR 599 / month");
  });

  await test.step("modules, limits and checkout prices are kept after a reload", async () => {
    await row.getByRole("link", { name: "Entitlements" }).click();
    await expect(page.getByRole("heading", { level: 1, name: `${NAME} — Entitlements` })).toBeVisible();

    // The portal lists the catalogue's own module names: customers' "Finance" is "GST" here.
    const finance = main.getByRole("switch", { name: "Toggle GST for this plan" });
    await expect(finance).toBeChecked();
    await finance.click();
    await expect(page.getByText("gst disabled for this plan.")).toBeVisible();

    const users = main.getByRole("row").filter({ has: page.getByRole("cell", { name: "Users", exact: true }) });
    await expect(users).toContainText("Not configured");
    await users.getByRole("combobox").first().selectOption("limited");
    await users.getByRole("spinbutton").fill("5");
    await users.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Users limit saved.")).toBeVisible();

    const dialog = await openDialog(page, page.getByRole("button", { name: "Add price" }));
    await dialog.getByLabel("Provider", { exact: true }).selectOption("stripe");
    await dialog.getByLabel("Amount").fill("599");
    await dialog.getByLabel("Price id").fill(`price_${KEY}`);
    await dialog.getByRole("button", { name: "Add price" }).click();
    await expect(page.getByText("Price added.")).toBeVisible();

    await page.reload();
    await expect(finance).not.toBeChecked();
    await expect(users.getByRole("cell").nth(1)).toHaveText("5");
    const price = main.getByRole("row").filter({ hasText: `price_${KEY}` });
    await expect(price).toContainText("Active");
    await price.getByRole("button", { name: "Deactivate" }).click();
    await expect(price).toContainText("Inactive");
  });

  await test.step("Compare plans shows the same modules", async () => {
    await page.goto("/platform/plans/compare");
    await expect(main.getByRole("switch", { name: `GST in ${NAME}` })).not.toBeChecked();
    await expect(main.getByRole("switch", { name: `CRM in ${NAME}` })).toBeChecked();
  });

  await test.step("a business owner sees the plan with its modules", async () => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const owner = await context.newPage();
    await loginAs(owner, "ownerA");
    await owner.goto(`/${loadTenants().businesses.A.slug}/billing/plans`);
    const card = owner.getByRole("region", { name: NAME });
    await expect(card).toContainText("CRMincluded");
    await expect(card).toContainText("Financenot included");
    // Its only checkout price was deactivated above, so nobody can buy it.
    await expect(card).toContainText("Not available monthly");
    await context.close();
  });

  const priceRow = await adminClient("platform").from("plan_prices").select("id").eq("provider_price_id", `price_${KEY}`).single();
  await expectAudited(page, "Plan Price Mapping", priceRow.data!.id, 2); // added, then deactivated
  await expectAudited(page, "Plan", `${KEY} new price`);
  errors.assertClean();
});
