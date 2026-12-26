/** Reminder emails name the appointment in the business's own time, not the server's. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rows: {} as Record<string, unknown>, send: vi.fn() }));

/** Any chain of filters ends in the table's rows: a list when awaited, one with maybeSingle(). */
function client() {
  const table = (name: string) => {
    const query: Record<string, unknown> = {};
    for (const step of ["select", "in", "not", "gt", "lte", "eq", "order", "range", "limit", "update"]) query[step] = () => query;
    query.maybeSingle = async () => ({ data: h.rows[name] ?? null, error: null });
    query.then = (resolve: (value: unknown) => unknown) => resolve({ data: [h.rows[name] ?? []].flat(), error: null });
    return query;
  };
  return { from: table, rpc: async () => ({ data: true, error: null }) };
}
vi.mock("@cofounderai/core/db/admin", () => ({ createAdminClient: client }));
vi.mock("../../db/admin", () => ({ createAdminClient: client }));
vi.mock("@cofounderai/core/email/platform-mailer", () => ({ onBehalfOf: (name: string, replyTo?: string | null) => ({ fromName: `${name} via WonderArk`, ...(replyTo ? { replyTo } : {}) }),  platformSender: async () => ({ fromEmail: "hello@example.com" }), sendPlatformEmail: h.send }));

const { sendDueReminders } = await import("./mutations");

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: new Date("2026-12-26T00:00:00Z"), toFake: ["Date"] });
  h.send.mockResolvedValue({ status: "sent" });
  h.rows = {
    events: { id: "e1", business_id: "b1", kind: "work", job_id: "j1", starts_at: "2026-12-26T19:30:00Z", status: "scheduled", arrival_window_start: "2026-12-26T19:30:00Z", arrival_window_end: "2026-12-26T21:30:00Z" },
    jobs: { number: "J-1", party_id: "p1", primary_contact_id: null },
    parties: { email: "customer@example.com" },
    businesses: { name: "Acme", website: null },
  };
});

describe("sendDueReminders", () => {
  it.each([
    ["Asia/Kolkata", /27 Dec 2026, 1:00.am, between 1:00.am and 3:00.am/],
    ["America/New_York", /26 Dec 2026, 2:30.pm, between 2:30.pm and 4:30.pm/],
    [null, /27 Dec 2026, 1:00.am/],
  ])("in %s", async (timezone, expected) => {
    h.rows.business_settings = { timezone };
    expect(await sendDueReminders()).toEqual({ internalSent: 0, customerSent: 1, skipped: 0 });
    expect(h.send.mock.calls[0]![0].text).toMatch(expected);
  });
});
