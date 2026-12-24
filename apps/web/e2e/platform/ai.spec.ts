import { expect, test } from "@playwright/test";
import { watchForErrors } from "../multi-user/support";
import { adminClient } from "../support/tenants";
import { expectAudited, openDialog } from "./support";

/**
 * ADM-AI: the AI routing policy (PLATFORM-P0-09.3) and the AI feature switches
 * (PLATFORM-P0-10.4). The routing policy is only recorded: no AI call reads it, and the page
 * says so. When a story makes calls follow it, the test of that belongs here.
 */

test("ADM-AI-01 the routing policy is saved, shown and audited", async ({ page }, testInfo) => {
  const errors = watchForErrors(page, testInfo);
  const platform = adminClient("platform");
  const before = await platform.from("ai_provider_routing").select("default_provider, default_model, module_overrides, fallback_provider").eq("id", true).single();
  expect(before.error).toBeNull();
  const reason = `e2e-qa routing ${Date.now()}`;
  try {
    await page.goto("/platform/ai-routing");
    await expect(page.getByText("no AI call is actually routed by this yet")).toBeVisible();
    const dialog = await openDialog(page, page.getByRole("button", { name: "Configure" }));
    await dialog.getByLabel("Default provider").selectOption("anthropic");
    await dialog.getByLabel("Default model").fill("e2e-qa-model");
    await dialog.getByLabel("Fallback provider").selectOption("openai");
    await dialog.getByLabel("CRM").selectOption("google");
    await expect(dialog.getByRole("button", { name: "Save changes" })).toBeDisabled(); // no reason yet
    await dialog.getByLabel("Reason (required)").fill(reason);
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("AI provider routing policy updated.")).toBeVisible();

    await page.reload();
    await expect(page.getByText("e2e-qa-model")).toBeVisible();
    await expect(page.getByRole("main").getByRole("listitem").filter({ hasText: "CRM" })).toContainText(/Google|Gemini/);
    const saved = await platform.from("ai_provider_routing").select("default_provider, default_model, module_overrides, fallback_provider").eq("id", true).single();
    expect(saved.data).toEqual({ default_provider: "anthropic", default_model: "e2e-qa-model", module_overrides: { crm: "google" }, fallback_provider: "openai" });
    await expectAudited(page, "AI Routing", reason);
    errors.assertClean();
  } finally {
    await platform.from("ai_provider_routing").update(before.data!).eq("id", true);
  }
});

test("ADM-AI-02 one AI feature is switched off and on again", async ({ page }, testInfo) => {
  const errors = watchForErrors(page, testInfo);
  // A feature no other spec uses: the switch applies to every business.
  const operation = "funding_investor_research";
  const enabled = async () => (await adminClient("platform").from("ai_operation_switches").select("enabled").eq("operation", operation).maybeSingle()).data?.enabled;

  await page.goto("/platform/ai-feature-policies");
  const row = page.getByRole("row").filter({ hasText: operation });
  let dialog = await openDialog(page, row.getByRole("button", { name: "Switch off" }));
  const confirm = dialog.getByRole("button", { name: "Switch off" });
  await dialog.getByLabel("Reason (required)").fill("e2e-qa switch off");
  await dialog.getByLabel(/to confirm/).fill("something else");
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel(/to confirm/).fill(operation);
  await confirm.click();
  await expect(row).toContainText("Off");
  await expect(row).toContainText("e2e-qa switch off");
  expect(await enabled()).toBe(false);

  dialog = await openDialog(page, row.getByRole("button", { name: "Switch on" }));
  await dialog.getByLabel("Reason (required)").fill("e2e-qa switch on");
  await dialog.getByRole("button", { name: "Switch on" }).click();
  await expect(row.getByRole("button", { name: "Switch off" })).toBeVisible();
  expect(await enabled()).toBe(true);
  errors.assertClean();
});
