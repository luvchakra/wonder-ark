import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { watchForErrors } from "../multi-user/support";
import { daysFromNow, insertRow, minutesFromNow, rows, runJob, withBusiness } from "../support/jobs";
import { adminClient, loadTenants, QA_PREFIX } from "../support/tenants";
import { expectAudited, openDialog, platformAdminId } from "./support";

/**
 * ADM-BILL (BILL-26..32): the billing console, as far as it goes without a payment
 * provider's keys. Nothing here contacts Razorpay or Stripe: no provider is switched on and
 * the subscription is an internal one. A real paid checkout, refund and provider sync still
 * need sandbox keys (docs/plan/14-SUBSCRIPTION-BILLING-BACKLOG.md §90-§94).
 */

const platform = () => adminClient("platform");

// One at a time: the lifecycle settings are platform-wide, and two of these tests change them.
test.describe.configure({ mode: "default" });

test("ADM-BILL-01 plan-change and lifecycle settings are checked, saved and shown", async ({ page }, testInfo) => {
  const errors = watchForErrors(page, testInfo);
  const COLUMNS = "upgrade_timing, downgrade_timing, proration_enabled, feature_grace_days, payment_grace_days";
  const before = await platform().from("billing_settings").select(COLUMNS).eq("id", true).single();
  expect(before.error).toBeNull();
  const reason = `e2e-qa settings ${Date.now()}`;
  const panel = (name: string) => page.locator("section").filter({ has: page.getByRole("heading", { name, exact: true }) });
  try {
    await page.goto("/platform/billing/providers");
    let dialog = await openDialog(page, panel("Billing settings").getByRole("button", { name: "Configure" }));
    await dialog.getByLabel("Upgrades").selectOption("next_renewal");
    await dialog.getByRole("switch", { name: "Proration enabled" }).setChecked(false);
    await expect(dialog.getByRole("button", { name: "Save settings" })).toBeDisabled(); // no reason yet
    await dialog.getByLabel("Reason (required)").fill(reason);
    await dialog.getByRole("button", { name: "Save settings" }).click();
    await expect(page.getByText("Billing settings saved.")).toBeVisible();

    // The website promises 30 read-only days, so fewer is refused.
    dialog = await openDialog(page, panel("Subscription lifecycle").getByRole("button", { name: "Configure" }));
    await dialog.getByLabel("Read-only period (days)").fill("10");
    await dialog.getByLabel("Payment grace (days)").fill("7");
    await dialog.getByLabel("Reason (required)").fill(reason);
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("At least 30 days");
    await dialog.getByLabel("Read-only period (days)").fill("45");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Subscription lifecycle saved.")).toBeVisible();

    await page.reload();
    await expect(panel("Billing settings")).toContainText("Upgrades take effectAt next renewal");
    await expect(panel("Billing settings")).toContainText("ProrationOff");
    await expect(panel("Subscription lifecycle")).toContainText("45 days read-only, then locked");
    await expect(panel("Subscription lifecycle")).toContainText("Modules stay on for 7 days");
    await expect.poll(async () => (await platform().from("billing_settings").select(COLUMNS).eq("id", true).single()).data).toMatchObject({
      upgrade_timing: "next_renewal",
      proration_enabled: false,
      feature_grace_days: 45,
      payment_grace_days: 7,
    });
    await expectAudited(page, "Billing Settings", reason, 2); // both forms
    errors.assertClean();
  } finally {
    await platform().from("billing_settings").update(before.data!).eq("id", true);
  }
});

test("ADM-BILL-02 a provider's keys are checked, stored encrypted and never shown again", async ({ page }, testInfo) => {
  const errors = watchForErrors(page, testInfo);
  const secret = `sk_test_e2eqa${Date.now()}`;
  const reason = `e2e-qa keys ${Date.now()}`;
  const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Stripe", exact: true }) });
  const before = await platform().from("billing_providers").select("*").eq("provider", "stripe").single();
  expect(before.error).toBeNull();
  try {
    await page.goto("/platform/billing/providers");
    const environment = before.data!.environment as "test" | "live";
    const wrong = environment === "test" ? "live" : "test";
    const dialog = await openDialog(page, card.getByRole("button", { name: "Set secrets" }));
    await dialog.getByLabel("Secret key", { exact: true }).fill(`sk_${wrong}_e2eqa000000`);
    await dialog.getByLabel("Reason (required)").fill(reason);
    await dialog.getByRole("button", { name: "Save secrets" }).click();
    await expect(dialog.getByRole("alert").first()).toContainText(`${wrong} key`);
    const right = secret.replace("sk_test_", `sk_${environment}_`);
    await dialog.getByLabel("Secret key", { exact: true }).fill(right);
    await dialog.getByRole("button", { name: "Save secrets" }).click();
    await expect(page.getByText("Stripe secrets saved.")).toBeVisible();

    const response = await page.reload();
    await expect(card.getByText(/^fingerprint /)).toBeVisible();
    await expect(card).toContainText("Disabled");
    expect(await response!.text()).not.toContain(right);
    const stored = await platform().from("billing_providers").select("*").eq("provider", "stripe").single();
    expect(JSON.stringify(stored.data)).not.toContain(right);
    const events = await platform().from("billing_provider_events").select("*").eq("reason", reason);
    expect(events.data).toHaveLength(1);
    expect(JSON.stringify(events.data)).not.toContain(right);
    await expectAudited(page, "Billing Provider", reason);
    errors.assertClean();
  } finally {
    await platform().from("billing_providers").update(before.data!).eq("provider", "stripe");
  }
});

test("ADM-BILL-03 a subscription is found, opened and cancelled, and its module goes read-only", async ({ page }, testInfo) => {
  const errors = watchForErrors(page, testInfo);
  const core = adminClient("core");
  // A business of the admin's own account, so no other spec's tenant changes; it is removed
  // with that account.
  const account = await core.from("account_members").select("account_id").eq("user_id", platformAdminId()).single();
  const name = `${QA_PREFIX} Subscriber ${Date.now()}`;
  const business = await core.from("businesses").insert({ account_id: account.data!.account_id, name }).select("id").single();
  expect(business.error).toBeNull();
  const businessId = business.data!.id as string;
  try {
    const plan = await platform().from("plans").select("id").eq("key", "pro").single();
    const sub = await platform()
      .from("subscriptions")
      .insert({ business_id: businessId, plan_id: plan.data!.id, provider: "internal", status: "active", currency: "INR", amount: 0, billing_interval: "month" })
      .select("id")
      .single();
    expect(sub.error).toBeNull();
    const license = await core
      .from("licenses")
      .upsert({ business_id: businessId, account_id: account.data!.account_id, module_key: "crm", status: "active", source: "subscription", subscription_id: sub.data!.id }, { onConflict: "business_id,module_key" });
    expect(license.error).toBeNull();

    await page.goto("/platform/billing");
    for (const tab of ["Payments", "Webhook events", "Providers", "Overview", "Subscriptions"]) {
      await page.getByRole("navigation", { name: "Billing sections" }).getByRole("link", { name: tab }).click();
      await expect(page.getByRole("navigation", { name: "Billing sections" }).getByRole("link", { name: tab })).toHaveAttribute("aria-current", "page");
    }
    await page.getByLabel("Business or provider id").fill(name);
    await page.getByRole("button", { name: "Apply" }).click();
    const row = page.getByRole("row").filter({ hasText: name });
    await expect(row).toContainText("Active");
    await row.getByRole("link", { name }).click();
    await expect(page.getByRole("heading", { name })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: "crm" })).toContainText("active");

    const dialog = await openDialog(page, page.getByRole("button", { name: "Cancel subscription" }));
    await dialog.getByRole("radio", { name: /^Immediately/ }).click();
    await dialog.getByLabel("Reason (required)").fill("e2e-qa cancel");
    const confirm = dialog.getByRole("button", { name: "Cancel immediately" });
    await expect(confirm).toBeDisabled(); // not acknowledged yet
    await dialog.getByRole("checkbox").click();
    await confirm.click();
    await expect(page.getByText("Subscription cancelled.")).toBeVisible();

    await expect(page.getByRole("button", { name: "Cancel subscription" })).toHaveCount(0);
    await expect(page.getByRole("row").filter({ hasText: "crm" })).toContainText("grace");
    const kept = await core.from("audit_log").select("action").eq("business_id", businessId).eq("action", "billing.subscription_cancelled");
    expect(kept.data).toHaveLength(1);
    errors.assertClean();
  } finally {
    await core.from("businesses").delete().eq("id", businessId);
  }
});

test("ARK-04 the billing job retries stored events, closes old checkouts and ends payment grace", async ({ request }) => {
  await withBusiness("Billing", ["discovery"], async (businessId) => {
    const { users, businesses } = loadTenants();
    const [plan] = await rows("platform", "plans", { key: "pro" }, "id");
    const checkout = (expires_at: string) =>
      insertRow("platform", "checkout_sessions", { business_id: businessId, plan_id: plan!.id, provider: "stripe", environment: "test", idempotency_key: randomUUID(), requested_by: users.ownerB.id, expires_at });
    const oldCheckout = await checkout(minutesFromNow(-5));
    // An event of a type nothing handles, so finishing it needs no payment provider.
    const provider_event_id = `evt_e2eqa_${randomUUID()}`;
    const event = await insertRow("platform", "billing_events", {
      provider: "stripe", environment: "test", provider_event_id, event_type: "e2e_qa.ignored", processing_status: "failed", attempt_count: 1, payload_hash: "e2e-qa",
      payload: { id: provider_event_id, type: "e2e_qa.ignored", created: 1, data: { object: {} } },
    });
    const subscription = await insertRow("platform", "subscriptions", { business_id: businessId, plan_id: plan!.id, provider: "stripe", environment: "test", status: "past_due", past_due_since: daysFromNow(-10) });
    await insertRow("core", "licenses", { account_id: businesses.B.accountId, business_id: businessId, module_key: "inventory", status: "active", source: "subscription", subscription_id: subscription.id });

    const grace = async (payment_grace_days: number | null) => expect((await platform().from("billing_settings").update({ payment_grace_days }).eq("id", true)).error).toBeNull();
    const licenses = async () => Object.fromEntries((await rows("core", "licenses", { business_id: businessId }, "module_key, status")).map((l) => [l.module_key, l.status]));
    try {
      await grace(14);
      await runJob(request, "billing");
      expect(await licenses(), "still inside the payment grace").toEqual({ discovery: "active", inventory: "active" });
      await grace(7);
      await runJob(request, "billing");
      expect(await licenses(), "only the module the subscription paid for").toEqual({ discovery: "active", inventory: "grace" });
      expect(await rows("platform", "billing_events", { id: event.id }, "processing_status, attempt_count")).toEqual([{ processing_status: "unhandled", attempt_count: 2 }]);
    } finally {
      await grace(null);
      await platform().from("billing_events").delete().eq("id", event.id);
    }
    expect(await rows("platform", "checkout_sessions", { id: oldCheckout.id }, "status")).toEqual([{ status: "expired" }]);
  });
});
