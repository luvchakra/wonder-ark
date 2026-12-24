import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { daysFromNow, insertRow, minutesFromNow, rows, runJob, withBusiness } from "../support/jobs";
import { adminClient, loadTenants } from "../support/tenants";

/**
 * ARK-04: the scheduled jobs do their work when they are called properly. Each test puts due
 * and not-yet-due rows in a business of its own, calls the job on the running app with the
 * real secret, and reads back what changed. Jobs run again to show a second run repeats
 * nothing. Refusals are in http-routes.spec.ts; the jobs that send email or call Meta are in
 * scheduled-jobs-outbound.spec.ts.
 */

test("expire-licenses starts and ends the read-only period", async ({ request }) => {
  await withBusiness("Licences", ["discovery"], async (businessId) => {
    const account_id = loadTenants().businesses.B.accountId;
    const license = (module_key: string, values: object) => insertRow("core", "licenses", { account_id, business_id: businessId, module_key, ...values });
    await license("inventory", { status: "active", cancel_at: daysFromNow(-1) });
    await license("fsm", { status: "active", cancel_at: daysFromNow(5) });
    await license("crm", { status: "grace", grace_ends_at: daysFromNow(-1) });
    await license("gst", { status: "grace", grace_ends_at: daysFromNow(5) });

    await runJob(request, "expire-licenses");
    await runJob(request, "expire-licenses");

    const licenses = await rows("core", "licenses", { business_id: businessId }, "module_key, status, cancel_at, grace_ends_at");
    expect(Object.fromEntries(licenses.map((l) => [l.module_key, l.status]))).toEqual({
      discovery: "active",
      inventory: "grace",
      fsm: "active",
      crm: "expired",
      gst: "grace",
    });
    // The cancelled module gets its full 30 days from today, not an already-past end date.
    const inventory = licenses.find((l) => l.module_key === "inventory")!;
    expect(inventory.cancel_at).toBeNull();
    expect(Date.parse(inventory.grace_ends_at as string)).toBeGreaterThan(Date.parse(daysFromNow(29)));

    const events = await rows("core", "license_events", { business_id: businessId }, "module_key, event_type");
    expect(events).toHaveLength(2);
    expect(events).toEqual(expect.arrayContaining([{ module_key: "inventory", event_type: "deactivated" }, { module_key: "crm", event_type: "expired" }]));
  });
});

test("expire-exports deletes the file of an expired export and keeps the others", async ({ request }) => {
  await withBusiness("Exports", ["discovery"], async (businessId) => {
    const bucket = adminClient().storage.from("exports");
    const exportJob = async (expires_at: string) => {
      const file_path = `${businessId}/${randomUUID()}.csv`;
      const upload = await bucket.upload(file_path, "name\ne2e-qa\n", { contentType: "text/csv" });
      expect(upload.error).toBeNull();
      const job = await insertRow("core", "export_jobs", {
        business_id: businessId, requested_by: loadTenants().users.ownerB.id, adapter_id: "e2e-qa", title: "e2e-qa", format: "csv", scope: "all", dedupe_key: file_path, status: "ready", file_path, expires_at,
      });
      return { id: job.id, file_path };
    };
    const old = await exportJob(daysFromNow(-1));
    const recent = await exportJob(daysFromNow(3));

    await runJob(request, "expire-exports");

    expect(await rows("core", "export_jobs", { id: old.id }, "status, file_path")).toEqual([{ status: "expired", file_path: null }]);
    expect(await rows("core", "export_jobs", { id: recent.id }, "status, file_path")).toEqual([{ status: "ready", file_path: recent.file_path }]);
    const files = (await bucket.list(businessId)).data!.map((f) => `${businessId}/${f.name}`);
    expect(files).toEqual([recent.file_path]);
    await bucket.remove([recent.file_path]);
  });
});

test("post-recurring-entries posts every month that is due, once", async ({ request }) => {
  await withBusiness("Recurring entries", ["gst"], async (businessId) => {
    const account = (account_number: string, name: string, type: string) => insertRow("gst", "accounts", { business_id: businessId, account_number, name, type });
    const rent = await account("6100", "e2e-qa Rent", "expense");
    const bank = await account("1100", "e2e-qa Bank", "asset");
    const today = new Date();
    const firstOfMonth = (offset: number) => new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + offset, 1)).toISOString().slice(0, 10);
    const template_lines = [{ accountId: rent.id, debit: 25000, credit: 0 }, { accountId: bank.id, debit: 0, credit: 25000 }];
    const entry = (name: string, values: object) => insertRow("gst", "recurring_entries", { business_id: businessId, name, frequency: "monthly", template_lines, ...values });
    const due = await entry("e2e-qa Rent", { anchor_date: firstOfMonth(-1) });
    await entry("e2e-qa Paused", { anchor_date: firstOfMonth(-1), is_active: false });
    await entry("e2e-qa Next month", { anchor_date: firstOfMonth(1) });

    expect(await runJob(request, "post-recurring-entries")).toMatchObject({ failed: 0 });
    await runJob(request, "post-recurring-entries");

    const { data: posted } = await adminClient("gst").from("journal_entries").select("posting_date, status, source_entity_id, journal_lines(account_id, debit, credit)").eq("business_id", businessId).order("posting_date");
    const lines = expect.arrayContaining([{ account_id: rent.id, debit: 25000, credit: 0 }, { account_id: bank.id, debit: 0, credit: 25000 }]);
    expect(posted).toEqual([firstOfMonth(-1), firstOfMonth(0)].map((posting_date) => ({ posting_date, status: "posted", source_entity_id: due.id, journal_lines: lines })));
    expect(await rows("gst", "recurring_entries", { id: due.id }, "last_run_on")).toEqual([{ last_run_on: firstOfMonth(0) }]);
  });
});

test("escalate-conversations raises unanswered messages by how long they have waited", async ({ request }) => {
  await withBusiness("Escalation", ["crm"], async (businessId) => {
    const employee = () => insertRow("core", "employees", { business_id: businessId });
    const [owner, manager] = [await employee(), await employee()];
    await insertRow("crm", "escalation_config", { business_id: businessId, manager_employee_id: manager.id });
    const message = async (minutesAgo: number, values: object = {}) => {
      const conversation = await insertRow("crm", "conversation", { business_id: businessId, primary_channel: "whatsapp", assigned_to: owner.id });
      return insertRow("crm", "interaction", {
        business_id: businessId, conversation_id: conversation.id, channel: "whatsapp", direction: "inbound", occurred_at: minutesFromNow(-minutesAgo), requires_response: true, ...values,
      });
    };
    await message(5);
    await message(600, { responded_at: minutesFromNow(-500) });
    const reminded = await message(30);
    const escalated = await message(90);
    const managed = await message(300);

    await runJob(request, "escalate-conversations");
    await runJob(request, "escalate-conversations");

    const followUps = await rows("crm", "follow_up", { business_id: businessId }, "interaction_id, escalation_stage, priority, owner_id");
    expect(followUps).toHaveLength(3);
    expect(followUps).toEqual(
      expect.arrayContaining([
        { interaction_id: reminded.id, escalation_stage: "reminder", priority: "normal", owner_id: owner.id },
        { interaction_id: escalated.id, escalation_stage: "owner_escalation", priority: "high", owner_id: owner.id },
        { interaction_id: managed.id, escalation_stage: "manager_escalation", priority: "high", owner_id: manager.id },
      ]),
    );

    // Waiting longer moves the same task up; it doesn't create a second one.
    await adminClient("crm").from("interaction").update({ occurred_at: minutesFromNow(-90) }).eq("id", reminded.id);
    await runJob(request, "escalate-conversations");
    expect(await rows("crm", "follow_up", { interaction_id: reminded.id }, "escalation_stage, priority")).toEqual([{ escalation_stage: "owner_escalation", priority: "high" }]);
  });
});

test("escalate-review-recovery-tasks raises overdue tasks for bad reviews nobody answered", async ({ request }) => {
  await withBusiness("Reviews", ["crm"], async (businessId) => {
    const task = async (review: object, due_at: string) => {
      const item = await insertRow("crm", "review_item", { business_id: businessId, provider: "google", external_review_id: randomUUID(), occurred_at: daysFromNow(-5), ...review });
      return (await insertRow("crm", "follow_up", { business_id: businessId, review_item_id: item.id, due_at })).id;
    };
    const overdue = await task({ rating: 3 }, daysFromNow(-1));
    const untouched = [
      await task({ rating: 3 }, daysFromNow(1)),
      await task({ rating: 3, status: "responded" }, daysFromNow(-1)),
      await task({ rating: 5 }, daysFromNow(-1)),
    ];

    await runJob(request, "escalate-review-recovery-tasks");

    const priorities = Object.fromEntries((await rows("crm", "follow_up", { business_id: businessId }, "id, priority")).map((f) => [f.id, f.priority]));
    expect(priorities).toEqual({ [overdue]: "high", ...Object.fromEntries(untouched.map((id) => [id, "normal"])) });
  });
});

test("billing retries stored events, closes old checkouts and ends payment grace", async ({ request }) => {
  await withBusiness("Billing", ["discovery"], async (businessId) => {
    const { users, businesses } = loadTenants();
    const platform = adminClient("platform");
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

    // The payment grace is one platform-wide setting; no other spec has a past-due subscription.
    const grace = async (payment_grace_days: number | null) => expect((await platform.from("billing_settings").update({ payment_grace_days }).eq("id", true)).error).toBeNull();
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
      await platform.from("billing_events").delete().eq("id", event.id);
    }
    expect(await rows("platform", "checkout_sessions", { id: oldCheckout.id }, "status")).toEqual([{ status: "expired" }]);
  });
});
