import { expect, test } from "@playwright/test";
import manifest from "../../../../packages/core/src/admin/schema-manifest.json";
import { adminClient, loadTenants, userClient } from "../support/tenants";
import { loginAs, watchForErrors } from "./support";

/**
 * EVENTS-01: a bill recorded in Finance reaches the ledger right after it is saved. Nothing
 * here calls the daily /api/cron/drain-events, so only the drain that follows the action can
 * have posted the entry.
 */
test("a recorded bill is in the ledger without waiting for the daily run", async ({ page }, testInfo) => {
  const errors = watchForErrors(page, testInfo);
  const { id: businessId, slug } = loadTenants().businesses.A;
  const core = adminClient("core");
  const supplier = await core.from("parties").insert({ business_id: businessId, name: "e2e-qa Supplier" }).select("id").single();
  expect(supplier.error).toBeNull();
  await core.from("party_roles").insert({ business_id: businessId, party_id: supplier.data!.id, role: "supplier" });

  await loginAs(page, "ownerA");
  await page.goto(`/${slug}/finance/accounts`);
  await page.getByRole("button", { name: "Set up chart of accounts" }).click();
  await expect(page.getByRole("button", { name: "Add account" })).toBeVisible();
  await page.goto(`/${slug}/finance/bills`);
  await page.getByRole("button", { name: /bill/i }).first().click();
  await page.locator("#party_id").selectOption(supplier.data!.id);
  await page.locator("#value_account_id").selectOption({ index: 1 });
  await page.locator("#taxable_value").fill("1250");
  await page.locator('form button[type="submit"]').last().click();
  await expect(page.locator("#party_id")).toHaveCount(0);

  const bill = await core.from("documents").select("id").eq("business_id", businessId).eq("party_id", supplier.data!.id).single();
  expect(bill.error).toBeNull();
  await expect
    .poll(async () => (await adminClient("gst").from("journal_entries").select("status").eq("source_document_id", bill.data!.id)).data, { timeout: 20_000 })
    .toEqual([{ status: "posted" }]);

  const events = await core.from("domain_events").select("status, attempts").eq("business_id", businessId).eq("type", "document.issued").contains("payload", { documentId: bill.data!.id });
  expect(events.data).toEqual([{ status: "processed", attempts: 0 }]);

  // Reversing it from its page posts the opposite entry and marks the original reversed.
  const entries = () => adminClient("gst").from("journal_entries").select("id, status, reversal_of_entry_id").eq("business_id", businessId).order("posted_at");
  const original = (await entries()).data![0]!;
  await page.goto(`/${slug}/finance/journal/${original.id}`);
  await page.getByRole("button", { name: "Reverse" }).click();
  await expect.poll(async () => (await entries()).data).toEqual([
    { ...original, status: "reversed" },
    { id: expect.any(String), status: "posted", reversal_of_entry_id: original.id },
  ]);
  errors.assertClean();
});

/** PLATFORM-P1-15.1: on a real Supabase stack, the check finds a match, and only the service role can ask. */
test("the database check matches a database with every migration", async () => {
  const live = await adminClient("platform").rpc("schema_snapshot");
  expect(live.error).toBeNull();
  expect(live.data).toEqual(manifest);

  const t = loadTenants();
  const { client } = await userClient(t.users.ownerA.email, t.password);
  expect((await client.schema("platform").rpc("schema_snapshot")).error?.code).toBe("42501");
});
