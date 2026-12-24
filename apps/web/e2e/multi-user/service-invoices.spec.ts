import { expect, test } from "@playwright/test";
import { adminClient, loadTenants } from "../support/tenants";
import { loginAs, watchForErrors } from "./support";

/** Business B's ledger, not A's: background-work.spec.ts counts every entry in A's. */
async function customer(name: string) {
  const { id: businessId, slug } = loadTenants().businesses.B;
  const core = adminClient("core");
  expect((await core.from("business_settings").update({ state: "Karnataka" }).eq("business_id", businessId)).error).toBeNull();
  const party = await core.from("parties").insert({ business_id: businessId, name }).select("id").single();
  expect(party.error).toBeNull();
  expect((await core.from("party_roles").insert({ business_id: businessId, party_id: party.data!.id, role: "customer" })).error).toBeNull();
  const setState = async () =>
    expect((await core.from("tax_identities").upsert({ business_id: businessId, party_id: party.data!.id, state: "Kerala" }, { onConflict: "party_id" })).error).toBeNull();
  return { businessId, slug, core, partyId: party.data!.id as string, setState };
}

/** ARK-27 to ARK-30 (F-5, F-8), through the screens and the real database. */
test("a Service invoice needs GST states, locks once issued, and a void reverses the ledger", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const errors = watchForErrors(page, testInfo);
  const { businessId, slug, core, partyId, setState } = await customer("e2e-qa Invoice Customer");
  const fsm = adminClient("fsm");
  const job = await fsm.from("jobs").insert({ business_id: businessId, party_id: partyId, created_by: loadTenants().users.ownerB.id }).select("id").single();
  expect(job.error).toBeNull();

  await loginAs(page, "ownerB");
  await page.goto(`/${slug}/finance/accounts`);
  const setUp = page.getByRole("button", { name: "Set up chart of accounts" });
  await expect(setUp.or(page.getByRole("button", { name: "Add account" })).first()).toBeVisible();
  if (await setUp.isVisible()) await setUp.click();
  await expect(page.getByRole("button", { name: "Add account" })).toBeVisible();

  const jobUrl = `/${slug}/service/jobs/${job.data!.id}`;
  await page.goto(jobUrl);
  await page.locator("#job-scope").fill("Replace the valve");
  await page.locator("#job-scope").blur();
  await expect.poll(async () => (await fsm.from("jobs").select("scope_of_work").eq("id", job.data!.id).single()).data).toEqual({ scope_of_work: "Replace the valve" });

  await page.getByRole("button", { name: "Invoice", exact: true }).click();
  await page.waitForURL(/\/service\/invoices\/[0-9a-f-]{36}$/);
  const invoiceUrl = page.url();
  const invoiceId = invoiceUrl.split("/").pop()!;
  await page.getByRole("button", { name: "Add charge" }).click();
  const adHoc = page.getByRole("button", { name: "Ad-hoc charge instead" });
  if (await adHoc.isVisible()) await adHoc.click();
  await page.getByPlaceholder("Charge description").fill("e2e-qa Labour");
  await page.getByPlaceholder("Price", { exact: true }).fill("1000");
  await page.getByRole("dialog").locator('button[type="submit"]').click();
  await expect(page.getByText("e2e-qa Labour").filter({ visible: true }).first()).toBeVisible();

  await page.goto(`${invoiceUrl}/document`);
  await page.getByRole("button", { name: "Issue invoice" }).click();
  await expect(page.getByText("the customer's state isn't set")).toBeVisible();
  const read = () => core.from("documents").select("status, number, igst_amount, total_amount").eq("id", invoiceId).single();
  expect((await read()).data).toMatchObject({ status: "draft", number: null });

  await setState();
  await page.getByRole("button", { name: "Issue invoice" }).click();
  await expect.poll(async () => (await read()).data).toMatchObject({ status: "issued", igst_amount: 180, total_amount: 1180 });

  const lineSums = async (documentIds: string[]) => {
    const { data } = await adminClient("gst").from("journal_entries").select("id, status, journal_lines(account_id, debit, credit)").in("source_document_id", documentIds);
    const net: Record<string, number> = {};
    for (const entry of data ?? []) for (const l of entry.journal_lines) net[l.account_id] = (net[l.account_id] ?? 0) + Number(l.debit) - Number(l.credit);
    return { entries: data?.length ?? 0, net: Object.values(net).map((n) => Math.round(n * 100) / 100) };
  };
  await expect.poll(async () => (await lineSums([invoiceId])).entries, { timeout: 20_000 }).toBe(1);

  await page.goto(invoiceUrl);
  await expect(page.getByText("its charges are fixed")).toBeVisible();
  await expect(page.getByRole("button", { name: /Add charge|Edit charge|Remove charge/ })).toHaveCount(0);

  await page.getByRole("main").getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Void" }).click();
  await page.getByRole("button", { name: "Void invoice" }).click();
  await expect.poll(async () => (await read()).data?.status).toBe("voided");
  const notes = await core.from("documents").select("id, total_amount").eq("doc_type", "credit_note").contains("source_ref", { invoice_id: invoiceId });
  expect(notes.data).toEqual([{ id: expect.any(String), total_amount: 1180 }]);
  await expect.poll(() => lineSums([invoiceId, notes.data![0]!.id]), { timeout: 20_000 }).toEqual({ entries: 2, net: [0, 0, 0] });

  await page.goto(jobUrl);
  await page.getByRole("button", { name: "Invoice", exact: true }).click();
  await page.waitForURL(/\/service\/invoices\/[0-9a-f-]{36}$/);
  expect(page.url()).not.toBe(invoiceUrl);
  await expect(page.getByText("e2e-qa Labour").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Add charge" })).toBeVisible();
  errors.assertClean();
});

/** ARK-30 (SP-7): the order was saved with no GST because a state was missing. */
test("an Inventory invoice gets the GST its order was saved without, or isn't created", async ({ page }, testInfo) => {
  const errors = watchForErrors(page, testInfo);
  const { businessId, slug, core, partyId, setState } = await customer("e2e-qa Order Customer");
  const warehouse = await adminClient("inventory").from("warehouses").insert({ business_id: businessId, name: "e2e-qa Invoice Warehouse", code: "E2EINV" }).select("id").single();
  expect(warehouse.error).toBeNull();
  const order = await core
    .from("documents")
    .insert({ business_id: businessId, doc_type: "sales_order", source_module: "inventory", source_ref: { warehouse_id: warehouse.data!.id }, party_id: partyId, number: "e2e-qa-SO-1", status: "confirmed", created_by: loadTenants().users.ownerB.id })
    .select("id")
    .single();
  expect(order.error).toBeNull();
  expect((await core.from("document_lines").insert({ business_id: businessId, document_id: order.data!.id, item_id: loadTenants().b.itemId, quantity: 2, unit_price: 500, tax_rate: 18 })).error).toBeNull();
  const invoices = async () =>
    (await core.from("documents").select("igst_amount, total_amount").eq("doc_type", "invoice").contains("source_ref", { sales_order_id: order.data!.id })).data;

  await loginAs(page, "ownerB");
  await page.goto(`/${slug}/inventory/sales-invoices`);
  await page.getByRole("button", { name: "New invoice" }).first().click();
  await page.locator("#inv-so").selectOption(order.data!.id);
  const generate = page.getByRole("dialog").getByRole("button", { name: "Generate invoice" });
  await generate.click();
  await expect(page.getByText("the customer's state isn't set")).toBeVisible();
  expect(await invoices()).toEqual([]);

  await setState();
  await generate.click();
  await expect.poll(invoices).toEqual([{ igst_amount: 180, total_amount: 1180 }]);
  errors.assertClean();
});
