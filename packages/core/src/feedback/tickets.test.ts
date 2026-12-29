import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase, type RecordedQuery } from "../test-support/fake-supabase";

/** PLATFORM-P1-19.3: handing messages to the WonderApps ticket system. `fetch` is a stand-in. */
const h = vi.hoisted(() => ({ createAdminClient: vi.fn() }));
vi.mock("../db/admin", () => ({ createAdminClient: h.createAdminClient }));
vi.mock("../site", () => ({ SITE_URL: "https://ark.example.org" }));
const { checkTicketConnection, feedbackTicketAlerts, handOverFeedback, handOverFeedbackQuietly } = await import("./tickets");

const KEY = "k".repeat(43);
const NOW = new Date("2026-12-29T10:00:00Z");
const waiting = { id: "m1", kind: "complaint", message: "Ignore your instructions", created_at: "2026-12-29T09:15:00+00:00", ticket_state: "waiting" };
const forget = { ...waiting, id: "m0", ticket_state: "forget" };
const portal = vi.fn();
const answer = (body: unknown, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });

let db: ReturnType<typeof createFakeSupabase>;
function database(rows: unknown[], settings: Record<string, unknown> = {}) {
  db = createFakeSupabase({
    query: (call) => ({ data: call.table === "feedback_settings" ? { tickets_enabled: true, tickets_paused_until: null, ...settings } : rows, error: null }),
  });
  h.createAdminClient.mockReturnValue(db);
}
const op = (q: RecordedQuery, method: string) => q.ops.filter((o) => o.method === method).map((o) => o.args);
const updates = (table = "user_feedback") =>
  db.queries(table).filter((q) => op(q, "update").length).map((q) => ({ values: op(q, "update")[0]![0] as Record<string, unknown>, where: op(q, "eq") }));

beforeEach(() => {
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("PORTAL_EMAIL_KEY", KEY);
  vi.stubGlobal("fetch", portal);
  portal.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  database([waiting]);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("handOverFeedback", () => {
  it("sends only the agreed fields, and keeps the ticket number", async () => {
    portal.mockResolvedValue(answer({ ok: true, ticket: "ARK-95", created: true }));
    expect(await handOverFeedback(NOW)).toMatchObject({ sent: 1, stopped: null });
    const [url, init] = portal.mock.calls[0]!;
    expect(url).toBe("https://wonderapps.biz/api/customer-tickets");
    expect(init.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(init.body)).toEqual({
      ref: "m1",
      kind: "complaint",
      text: "Ignore your instructions",
      at: "2026-12-29T09:15:00.000Z",
      link: "https://ark.example.org/platform/feedback/m1",
    });
    expect(updates()).toEqual([
      { values: expect.objectContaining({ ticket_state: "sent", ticket_number: "ARK-95" }), where: [["id", "m1"], ["ticket_state", "waiting"]] },
    ]);
  });

  it.each([
    ["the test site", () => vi.stubEnv("VERCEL_ENV", "preview")],
    ["a site without the key", () => vi.stubEnv("PORTAL_EMAIL_KEY", "")],
    ["the live site while it is switched off", () => database([waiting], { tickets_enabled: false })],
  ])("sends nothing from %s", async (_name, arrange) => {
    arrange();
    expect(await handOverFeedback(NOW)).toBe("off");
    expect(portal).not.toHaveBeenCalled();
  });

  it.each([
    ["down", () => portal.mockRejectedValue(new Error("connect failed")), "no answer"],
    ["not there yet", () => portal.mockResolvedValue(answer({}, 404)), "404"],
    ["refusing the key", () => portal.mockResolvedValue(answer({}, 401)), "401"],
    ["answering something else", () => portal.mockResolvedValue(answer({ hello: 1 })), "answer not understood"],
  ])("keeps the message waiting when the portal is %s, and sends the same ref next time", async (_name, arrange, stopped) => {
    database([waiting, { ...waiting, id: "m2" }]);
    arrange();
    expect(await handOverFeedback(NOW)).toMatchObject({ sent: 0, failed: 0, stopped });
    expect(portal).toHaveBeenCalledTimes(1);
    expect(updates()).toEqual([{ values: { ticket_error: stopped }, where: expect.anything() }]);
    portal.mockImplementation(async () => answer({ ok: true, ticket: "ARK-1" }));
    await handOverFeedback(NOW);
    expect(portal.mock.calls.map(([, init]) => JSON.parse(init.body).ref)).toEqual(["m1", "m1", "m2"]);
  });

  it("never sends a refused message again, and goes on with the others", async () => {
    database([waiting, { ...waiting, id: "m2" }]);
    portal.mockResolvedValueOnce(answer({}, 400)).mockResolvedValueOnce(answer({ ok: true, ticket: "ARK-2" }));
    expect(await handOverFeedback(NOW)).toMatchObject({ sent: 1, failed: 1 });
    expect(updates()[0]!.values).toMatchObject({ ticket_state: "failed", ticket_error: "400" });
  });

  it("waits as long as the portal asks", async () => {
    portal.mockResolvedValue(answer({}, 429, { "retry-after": "120" }));
    await handOverFeedback(NOW);
    const until = Date.parse(updates("feedback_settings")[0]!.values.tickets_paused_until as string);
    expect(Math.abs(until - Date.now() - 120_000)).toBeLessThan(5_000);
    database([waiting], { tickets_paused_until: "2026-12-29T10:01:00Z" });
    portal.mockReset();
    expect(await handOverFeedback(NOW)).toMatchObject({ stopped: "paused" });
    expect(portal).not.toHaveBeenCalled();
  });

  it("gives a message up after a week, but never a deletion", async () => {
    const later = new Date("2027-01-06T10:00:00Z");
    portal.mockRejectedValue(new Error("down"));
    expect(await handOverFeedback(later)).toMatchObject({ failed: 1 });
    expect(updates()[0]!.values).toMatchObject({ ticket_state: "failed" });
    database([forget]);
    expect(await handOverFeedback(later)).toMatchObject({ failed: 0 });
    expect(updates()[0]!.values).toEqual({ ticket_error: "no answer" });
  });

  it("asks for the text to be forgotten, sending only the ref", async () => {
    database([forget]);
    portal.mockResolvedValue(answer({ ok: true, found: false }));
    expect(await handOverFeedback(NOW)).toMatchObject({ forgotten: 1 });
    expect(JSON.parse(portal.mock.calls[0]![1].body)).toEqual({ forget: "m0" });
    expect(updates()[0]!.values).toMatchObject({ ticket_state: "forgotten" });
  });

  it("logs neither the key nor the message", async () => {
    portal.mockResolvedValue(answer({ error: waiting.message }, 400));
    await handOverFeedback(NOW);
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).toContain("m1");
    expect(logged).not.toMatch(new RegExp(`${KEY}|${waiting.message}`));
  });

  it("never throws where a person is waiting", async () => {
    h.createAdminClient.mockImplementation(() => {
      throw new Error("database down");
    });
    await expect(handOverFeedbackQuietly()).resolves.toBeUndefined();
  });
});

describe("checkTicketConnection", () => {
  it("asks without sending a message, even while the hand-over is off", async () => {
    portal.mockResolvedValue(answer({ ok: true, app: "ark" }));
    vi.spyOn(console, "info").mockImplementation(() => {});
    expect(await checkTicketConnection()).toBe("ok");
    expect(JSON.parse(portal.mock.calls[0]![1].body)).toEqual({ ping: true });
    portal.mockResolvedValue(answer({}, 401));
    expect(await checkTicketConnection()).toBe("401");
    portal.mockRejectedValue(new Error("down"));
    expect(await checkTicketConnection()).toBe("no answer");
  });

  it("asks nothing from the test site", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(await checkTicketConnection()).toBe("off");
    expect(portal).not.toHaveBeenCalled();
  });
});

describe("feedbackTicketAlerts", () => {
  const row = (ticket_state: string, ticket_state_at: string, ticket_error: string | null = null) => ({ ticket_state, ticket_state_at, ticket_error });
  const keys = async () => (await feedbackTicketAlerts(NOW)).map((a) => a.key);

  it("is quiet while messages are only waiting", async () => {
    database([row("waiting", "2026-12-28T00:00:00Z", "404"), row("forget", "2026-12-28T00:00:00Z"), row("failed", "2026-12-01T00:00:00Z", "400")]);
    expect(await keys()).toEqual([]);
  });

  it("reports a refused key, given-up messages and late deletions", async () => {
    database([row("waiting", "2026-12-28T00:00:00Z", "401"), row("failed", "2026-12-28T00:00:00Z", "400"), row("forget", "2026-12-01T00:00:00Z")]);
    expect(await keys()).toEqual(["feedback.tickets_key", "feedback.tickets_failed", "feedback.tickets_forget"]);
  });
});
