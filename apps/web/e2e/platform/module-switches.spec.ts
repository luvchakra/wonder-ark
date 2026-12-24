import { expect, test, type Page } from "@playwright/test";
import { loginAs, watchForErrors } from "../multi-user/support";
import { adminClient, loadTenants } from "../support/tenants";
import { expectAudited, openDialog } from "./support";

/**
 * ADM-MOD (PLATFORM-P0-07): a module's platform-wide switch. It reaches every business, so
 * this file runs in its own project after all the others (playwright.config.ts). The switch
 * is enforced by the route guard and by requireModule() in every write; licences, not this
 * switch, are what the database's own policies check.
 */

async function setStatus(page: Page, from: string, to: string, opts: { reason: string; message?: string; blocks: boolean }) {
  await page.goto("/platform/modules");
  const row = page.getByRole("row").filter({ has: page.getByText("inventory", { exact: true }) });
  const dialog = await openDialog(page, row.getByRole("button", { name: from, exact: true }));
  await dialog.getByLabel("New status").selectOption({ label: to });
  if (opts.message !== undefined) await dialog.getByLabel("Customer-facing message (optional)").fill(opts.message);
  const save = dialog.getByRole("button", { name: "Save status" });
  await expect(save).toBeDisabled(); // no reason yet
  await dialog.getByLabel("Reason (required)").fill(opts.reason);
  if (opts.blocks) {
    // At least tenants A and B hold the module.
    await expect(dialog.getByText(/^\d+ businesses currently have an active or grace-period license/)).toBeVisible();
    await expect(save).toBeDisabled(); // not acknowledged yet
    await dialog.getByRole("checkbox").click();
  }
  await save.click();
  await expect(row.getByRole("button", { name: to, exact: true })).toBeVisible();
}

test("ADM-MOD a module is closed to every business, made read-only, and opened again", async ({ page, browser }, testInfo) => {
  test.setTimeout(180_000);
  const errors = watchForErrors(page, testInfo);
  const t = loadTenants();
  const stamp = `e2e-qa ${Date.now()}`;
  const products = `/${t.businesses.A.slug}/inventory/products`;

  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const owner = await context.newPage();
  await loginAs(owner, "ownerA");
  const inventory = adminClient("inventory");
  const saved = async (sku: string) => (await inventory.from("products").select("id").eq("org_id", t.businesses.A.id).eq("sku", sku)).data?.length;
  const addProduct = async (sku: string) => {
    await owner.getByRole("button", { name: "New product" }).click();
    const dialog = owner.getByRole("dialog");
    await dialog.getByLabel("Name", { exact: true }).fill(`${stamp} ${sku}`);
    await dialog.getByLabel("SKU", { exact: true }).fill(sku);
    await dialog.getByRole("button", { name: /^(Add|Create|Save) / }).click();
  };

  try {
    await test.step("maintenance closes it, with the admin's message", async () => {
      await setStatus(page, "Available", "Maintenance", { reason: `${stamp} maintenance`, message: "e2e-qa back at 5pm", blocks: true });
      await owner.goto(products);
      await expect(owner.getByRole("heading", { name: "Inventory is temporarily down for maintenance" })).toBeVisible();
      await expect(owner.getByText("e2e-qa back at 5pm")).toBeVisible();
      await owner.goto(`/${t.businesses.A.slug}/crm/leads`);
      await expect(owner.getByRole("heading", { level: 1 })).not.toContainText("temporarily");
    });

    await test.step("read-only shows the data and refuses changes", async () => {
      await setStatus(page, "Maintenance", "Read-only", { reason: `${stamp} read-only`, message: "", blocks: true });
      await owner.goto(products);
      await expect(owner.getByText("e2e-qa A Product").filter({ visible: true }).first()).toBeVisible();
      await addProduct("E2E-QA-RO");
      await expect(owner.getByText("Inventory is temporarily read-only").first()).toBeVisible();
      expect(await saved("E2E-QA-RO")).toBe(0);
    });

    await test.step("available again, with nothing lost", async () => {
      await setStatus(page, "Read-only", "Available", { reason: `${stamp} available`, blocks: false });
      await owner.goto(products);
      await expect(owner.getByText("e2e-qa A Product").filter({ visible: true }).first()).toBeVisible();
      await addProduct("E2E-QA-OK");
      await expect.poll(() => saved("E2E-QA-OK")).toBe(1);
    });

    await expectAudited(page, "Module Status", `${stamp} maintenance`);
    errors.assertClean();
  } finally {
    // Whatever failed above, the module is open again for the next run.
    await adminClient("platform").from("modules").update({ status: "available", customer_facing_message: null }).eq("module_key", "inventory");
    await context.close();
  }
});
