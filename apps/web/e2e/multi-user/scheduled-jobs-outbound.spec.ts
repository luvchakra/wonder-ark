import { mock } from "node:test";
import { expect, test } from "@playwright/test";
import * as checkWhatsAppHealth from "../../app/api/cron/check-whatsapp-health/route";
import * as opsAlerts from "../../app/api/cron/ops-alerts/route";
import * as sendComplianceReminders from "../../app/api/cron/send-compliance-reminders/route";
import * as sendReminders from "../../app/api/cron/send-reminders/route";
import { daysFromNow, encryptSecret, insertRow, rows, withBusiness } from "../support/jobs";
import { adminClient, loadTenants } from "../support/tenants";

/**
 * ARK-04: the scheduled jobs that email people or call Meta. Their route handlers run inside
 * this test process, against the same throwaway database, so that the two ways out can be
 * replaced: the mail library hands every message to `outbox`, and a request to anywhere but
 * the local stack gets a made-up Meta answer. Nothing leaves the machine.
 */

type Mail = { to: string | string[]; subject: string; text: string };
const outbox: Mail[] = [];
const sentTo = (address: string) => outbox.filter((m) => [m.to].flat().some((to) => String(to).includes(address)));

/** What Meta answers for each access token; any other token is fine. */
const metaStatus: Record<string, number> = { "e2e-qa-revoked": 401 };
const metaCalls: string[] = [];

const realFetch = globalThis.fetch;

test.beforeAll(async () => {
  // A numeric address passes the mail host check without a DNS lookup. This one belongs to a
  // range withdrawn from use (RFC 7526), so nothing would answer even if it were dialled.
  Object.assign(process.env, { SMTP_HOST: "192.88.99.1", SMTP_PORT: "465", SMTP_USERNAME: "e2e-qa", SMTP_PASSWORD: "e2e-qa", SMTP_FROM_EMAIL: "e2e-qa@e2e.wonderark.test" });
  // Every mailer the library makes shares this method, the app's included.
  const { createTransport } = await import("nodemailer");
  const mailer = Object.getPrototypeOf(createTransport({ jsonTransport: true })) as { sendMail: unknown };
  mailer.sendMail = async (message: Mail) => {
    outbox.push(message);
    return { messageId: "e2e-qa", accepted: [message.to], rejected: [] };
  };

  const local = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin === local) return realFetch(input, init);
    if (url.hostname !== "graph.facebook.com") throw new Error(`Unexpected request to ${url.hostname}`);
    metaCalls.push(url.pathname);
    const token = new Headers(init?.headers).get("authorization")?.replace("Bearer ", "") ?? "";
    return new Response("{}", { status: metaStatus[token] ?? 200 });
  };
});

test.beforeEach(() => {
  outbox.length = 0;
  metaCalls.length = 0;
});

test.afterAll(() => {
  globalThis.fetch = realFetch;
});

async function run(route: { GET: (request: Request) => Promise<Response> }): Promise<Record<string, number>> {
  const response = await route.GET(new Request("http://localhost/api/cron", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }));
  expect(response.status).toBe(200);
  return (await response.json()) as Record<string, number>;
}

test("check-whatsapp-health marks a revoked number and clears one that works again", async () => {
  await withBusiness("WhatsApp health", ["crm"], async (businessId) => {
    const connection = (name: string, token: string, status: string) =>
      insertRow("crm", "channel_connection", { business_id: businessId, channel: "whatsapp", provider: "whatsapp_cloud_api", external_account_id: `e2e-qa-${name}-${businessId}`, status, access_token_encrypted: encryptSecret(token) });
    const revoked = await connection("revoked", "e2e-qa-revoked", "connected");
    const recovered = await connection("recovered", "e2e-qa-good", "provider_error");
    const off = await connection("off", "e2e-qa-revoked", "disconnected");

    await run(checkWhatsAppHealth);
    await run(checkWhatsAppHealth);

    const status = Object.fromEntries((await rows("crm", "channel_connection", { business_id: businessId }, "id, status")).map((c) => [c.id, c.status]));
    expect(status).toEqual({ [revoked.id]: "reauthorization_required", [recovered.id]: "connected", [off.id]: "disconnected" });
    expect(metaCalls.some((path) => path.includes(`e2e-qa-off-${businessId}`)), "a disconnected number is never checked").toBe(false);
    // One audit entry per change, not one per run.
    expect(await rows("core", "audit_log", { business_id: businessId, action: "crm_channel_connection.health_changed" }, "id")).toHaveLength(2);
  });
});

test("send-reminders emails the customer and the assigned person once", async () => {
  const { users } = loadTenants();
  await withBusiness("Reminders", ["fsm"], async (businessId) => {
    const customerEmail = `customer-${businessId}@e2e.wonderark.test`;
    const party = await insertRow("core", "parties", { business_id: businessId, name: "e2e-qa Customer", email: customerEmail });
    const work = await insertRow("fsm", "jobs", { business_id: businessId, party_id: party.id, description: "e2e-qa Job", created_by: users.ownerB.id });
    const visit = (values: object) => insertRow("fsm", "events", { business_id: businessId, job_id: work.id, kind: "work", created_by: users.ownerB.id, starts_at: daysFromNow(1), ...values });
    const due = await visit({});
    await visit({ starts_at: daysFromNow(6) });
    await visit({ status: "cancelled" });
    const internal = await visit({ kind: "reminder", description: `e2e-qa Order parts ${businessId}` });
    const employee = await insertRow("core", "employees", { business_id: businessId, user_id: users.ownerB.id });
    await insertRow("fsm", "event_assignees", { business_id: businessId, event_id: internal.id, employee_id: employee.id });

    await run(sendReminders);
    await run(sendReminders);

    expect(sentTo(customerEmail)).toEqual([expect.objectContaining({ subject: expect.stringContaining("Your appointment with e2e-qa Reminders: "), text: expect.stringContaining("upcoming appointment") })]);
    expect(sentTo(users.ownerB.email).filter((m) => m.text.includes(`Order parts ${businessId}`))).toHaveLength(1);
    const marked = await rows("fsm", "events", { business_id: businessId }, "id, customer_reminder_sent_at, internal_reminder_sent_at");
    expect(marked.filter((e) => e.customer_reminder_sent_at).map((e) => e.id)).toEqual([due.id]);
    expect(marked.filter((e) => e.internal_reminder_sent_at).map((e) => e.id)).toEqual([internal.id]);
  });
});

test("send-compliance-reminders emails each GST return a week and a day before it is due", async () => {
  const { users } = loadTenants();
  await withBusiness("GST reminders", ["gst"], async (businessId) => {
    const name = `e2e-qa GST reminders ${businessId}`;
    await adminClient("core").from("businesses").update({ name }).eq("id", businessId);
    await insertRow("core", "business_members", { business_id: businessId, user_id: users.ownerB.id, role: "owner" });
    await insertRow("gst", "tax_registrations", { business_id: businessId, country: "IN", regime: "GST", jurisdiction: "Karnataka", registration_number: "29ABCDE1234F1Z5", is_primary: true, registered_from: "2026-06-10" });

    /** The subjects sent to this business when the job runs on a given day. */
    const on = async (date: string) => {
      outbox.length = 0;
      mock.timers.enable({ apis: ["Date"], now: new Date(`${date}T06:00:00Z`) });
      try {
        await run(sendComplianceReminders);
      } finally {
        mock.timers.reset();
      }
      return sentTo(users.ownerB.email).filter((m) => JSON.stringify(m).includes(name)).map((m) => m.subject).sort();
    };

    expect(await on("2027-01-03")).toEqual([]);
    expect(await on("2027-01-04")).toEqual(["GSTR1 filing due in 7 days (11 Jan 2027)"]);
    expect(await on("2027-01-04"), "a second run the same day").toEqual([]);
    expect(await on("2027-01-10")).toEqual(["GSTR1 filing due in 1 day (11 Jan 2027)"]);
    expect(await on("2027-01-13")).toEqual(["GSTR3B filing due in 7 days (20 Jan 2027)"]);
    // A return already filed needs no reminder.
    await insertRow("gst", "return_periods", { business_id: businessId, return_type: "gstr3b", period_start: "2026-12-01", period_end: "2026-12-31", status: "filed", snapshot: {} });
    expect(await on("2027-01-19")).toEqual([]);
    // A run that was missed: one email, with the days that are really left.
    expect(await on("2027-02-06")).toEqual(["GSTR1 filing due in 5 days (11 Feb 2027)"]);
    expect(await on("2027-02-19")).toEqual(["GSTR3B filing due in 1 day (20 Feb 2027)"]);
    expect(await on("2027-02-20"), "both reminders are covered").toEqual([]);
    // The yearly return: none for the year before the business was registered.
    expect(await on("2026-12-24")).toEqual([]);
    expect(await on("2027-12-24")).toEqual(["GSTR9 filing due in 7 days (31 Dec 2027)"]);
  });
});

test("ops-alerts emails the platform's operators once about a new problem", async () => {
  const operator = "e2e-qa-operator@e2e.wonderark.test";
  process.env.PLATFORM_ADMIN_EMAILS = operator;
  const platform = adminClient("platform");
  const alert_key = "queue.billing_events.dead_letter";
  await platform.from("ops_alerts").delete().eq("alert_key", alert_key);
  const event = await insertRow("platform", "billing_events", {
    provider: "stripe", environment: "test", provider_event_id: `evt_e2eqa_dead_${Date.now()}`, event_type: "e2e_qa.dead", processing_status: "failed", attempt_count: 8, payload_hash: "e2e-qa", payload: {},
  });
  try {
    await run(opsAlerts);
    await run(opsAlerts);
    expect(sentTo(operator).filter((m) => m.subject.includes("billing webhook(s) failed after every retry"))).toHaveLength(1);
    expect(await rows("platform", "ops_alerts", { alert_key }, "severity, resolved_at, notify_error, notified_at")).toEqual([
      { severity: "critical", resolved_at: null, notify_error: null, notified_at: expect.any(String) },
    ]);
  } finally {
    await platform.from("billing_events").delete().eq("id", event.id);
  }
  // Once the problem is gone, the next run closes the alert.
  await run(opsAlerts);
  expect(await rows("platform", "ops_alerts", { alert_key }, "resolved_at")).toEqual([{ resolved_at: expect.any(String) }]);
  await platform.from("ops_alerts").delete().eq("alert_key", alert_key);
});
