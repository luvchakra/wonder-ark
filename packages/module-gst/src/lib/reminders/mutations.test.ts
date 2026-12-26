import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** ARK-39: a reminder says how many days are left on the day it is sent. Only GSTR-3B has a
 * due-date rule here, so December's return, due 20 January, is the only one. */
const state = vi.hoisted(() => ({ sent: [] as { lead_days: number }[], subjects: [] as string[], result: "sent" }));

vi.mock("@cofounderai/core/admin/platform-key-store", () => ({ platformKey: vi.fn() }));
vi.mock("@cofounderai/core/email/platform-mailer", () => ({
  platformSender: async () => ({ fromEmail: "noreply@example.com" }),
  sendPlatformEmail: async (mail: { subject: string }) => (state.subjects.push(mail.subject), { status: state.result }),
}));
vi.mock("../calendar/due-dates", () => ({ gstr1DueDate: vi.fn(), gstr9DueDate: vi.fn(), gstr3bDueDate: (periodEnd: string) => (periodEnd === "2026-12-31" ? "2027-01-20" : "2027-02-20") }));

const client = () => ({
  rpc: async () => ({ data: true, error: null }),
  from: (table: string) => {
    const data: Record<string, unknown[]> = {
      tax_rules: [{ rule_key: "gstr3b_filing_due_dates", value: {} }],
      tax_registrations: [{ business_id: "b1", jurisdiction: "Karnataka", registered_from: null, metadata: {} }],
      filing_reminders_sent: state.sent,
      businesses: [{ name: "Acme", website: null }],
      business_members: [{ user_id: "u1" }],
      user_profiles: [{ email: "owner@example.com" }],
    };
    const list = data[table] ?? [];
    const query: Record<string, unknown> = {
      insert: async (row: { lead_days: number }) => (state.sent.push(row), { error: null }),
      maybeSingle: async () => ({ data: list[0] ?? null, error: null }),
      then: (resolve: (result: unknown) => unknown) => resolve({ data: list, error: null }),
    };
    for (const method of ["select", "eq", "is", "in", "lte", "or", "order"]) query[method] = () => query;
    return query;
  },
});
vi.mock("../../db/admin", () => ({ createAdminClient: () => client() }));
vi.mock("@cofounderai/core/db/admin", () => ({ createAdminClient: () => client() }));

import { sendDueComplianceReminders } from "./mutations";

const runOn = async (date: string) => {
  vi.setSystemTime(new Date(`${date}T06:00:00Z`));
  state.subjects = [];
  await sendDueComplianceReminders();
  return state.subjects;
};

beforeEach(() => {
  vi.useFakeTimers();
  state.sent = [];
  state.result = "sent";
});
afterEach(() => vi.useRealTimers());

describe("sendDueComplianceReminders", () => {
  it("on time, says 7 days and then 1 day", async () => {
    expect(await runOn("2027-01-13")).toEqual(["GSTR3B filing due in 7 days (20 Jan 2027)"]);
    expect(await runOn("2027-01-14")).toEqual([]);
    expect(await runOn("2027-01-19")).toEqual(["GSTR3B filing due in 1 day (20 Jan 2027)"]);
  });

  it("sent late, says the days really left", async () => {
    expect(await runOn("2027-01-16")).toEqual(["GSTR3B filing due in 4 days (20 Jan 2027)"]);
    expect(await runOn("2027-01-20")).toEqual(["GSTR3B filing due today (20 Jan 2027)"]);
  });

  it("sends one email when both reminders are due at once", async () => {
    expect(await runOn("2027-01-19")).toEqual(["GSTR3B filing due in 1 day (20 Jan 2027)"]);
    expect(state.sent.map((r) => r.lead_days)).toEqual([7, 1]);
    expect(await runOn("2027-01-20")).toEqual([]);
  });

  it("tries again on the next run when the email could not be sent", async () => {
    state.result = "failed";
    await runOn("2027-01-13");
    expect(state.sent).toEqual([]);
    state.result = "sent";
    expect(await runOn("2027-01-14")).toEqual(["GSTR3B filing due in 6 days (20 Jan 2027)"]);
  });
});
