import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase, usedOp } from "@cofounderai/core/test-support/fake-supabase";

const s = vi.hoisted(() => ({ client: null as unknown, startsAt: "", lead: 48 }));
const send = vi.hoisted(() => vi.fn(async () => ({ status: "sent" })));
vi.mock("@cofounderai/core/db/admin", () => ({ createAdminClient: () => s.client }));
vi.mock("../../db/admin", () => ({ createAdminClient: () => s.client }));
vi.mock("@cofounderai/core/email/platform-mailer", () => ({ platformSender: async () => ({ fromEmail: "a@example.com" }), sendPlatformEmail: send }));

import { sendDueReminders } from "./mutations";

/** The run is once a day, at 06:00 UTC. */
beforeEach(() => {
  send.mockClear();
  vi.useFakeTimers({ now: new Date("2026-12-26T06:00:00Z"), toFake: ["Date"] });
  s.client = createFakeSupabase({
    query: (call) => {
      if (call.table === "events")
        return {
          data: usedOp(call, "update") ? null : [{ id: "e", business_id: "b", kind: "work", job_id: "j", opportunity_id: null, starts_at: s.startsAt, status: "scheduled", arrival_window_start: null, arrival_window_end: null }],
          error: null,
        };
      if (call.table === "settings") return { data: [{ business_id: "b", reminder_lead_hours: s.lead }], error: null };
      if (call.table === "business_settings") return { data: { timezone: "Asia/Kolkata" }, error: null };
      if (call.table === "jobs") return { data: { party_id: "p", primary_contact_id: null }, error: null };
      if (call.table === "parties") return { data: { email: "customer@example.com" }, error: null };
      return { data: { name: "e2e-qa", website: null }, error: null };
    },
    rpc: () => ({ data: true, error: null }),
  });
});
afterEach(() => vi.useRealTimers());

describe("appointment reminders", () => {
  it("ARK-64: with a 2-hour lead, tomorrow morning's visit is sent now, because the next run is too late", async () => {
    s.lead = 2;
    s.startsAt = "2026-12-27T04:00:00Z";
    expect((await sendDueReminders()).customerSent).toBe(1);
  });

  it("waits for a later run when there is one before the visit", async () => {
    s.lead = 2;
    s.startsAt = "2026-12-27T12:00:00Z";
    expect((await sendDueReminders()).customerSent).toBe(0);
  });

  it("ARK-58: gives the time on the business's clock, not the server's", async () => {
    s.lead = 48;
    s.startsAt = "2026-12-27T03:30:00Z"; // 9:00 in India
    await sendDueReminders();
    const [mail] = send.mock.calls[0] as unknown as [{ text: string }];
    expect(mail.text).toMatch(/27 Dec 2026, 9:00/i);
  });
});
