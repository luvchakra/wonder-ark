/** HUB-03: one email per crash, retried only when it surely didn't go, and never more than the
 * daily limit. The table is a small stand-in; the real constraint and the resolving function
 * are tested in scripts/test-platform-ops-alerts-rls.mjs. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RecordedQuery } from "../test-support/fake-supabase";

const h = vi.hoisted(() => ({ emailOperators: vi.fn(), client: null as unknown }));
vi.mock("../email/operator-email", () => ({ emailOperators: h.emailOperators, operatorEmails: async () => ["ops@example.org"] }));
vi.mock("../db/admin", () => ({ createAdminClient: () => h.client }));

const { createFakeSupabase } = await import("../test-support/fake-supabase");

type Row = Record<string, unknown> & { details: Record<string, unknown> };
let rows: Row[];
let sentToday: number;
let reportCrash: typeof import("./crash-alerts").reportCrash;
let crashesStillOpen: typeof import("./crash-alerts").crashesStillOpen;

function respond({ ops }: RecordedQuery) {
  const op = (method: string, column?: string) => ops.find((o) => o.method === method && (column === undefined || o.args[0] === column));
  const insert = op("insert")?.args[0] as Row | undefined;
  if (insert) {
    if (rows.some((r) => r.alert_key === insert.alert_key && !r.resolved_at)) return { data: null, error: { code: "23505", message: "duplicate" } };
    rows.push({ id: `a${rows.length + 1}`, notified_at: null, resolved_at: null, ...insert });
    return { data: { id: `a${rows.length}` }, error: null };
  }
  const due = op("lt")?.args[1] as string | undefined;
  const matching = rows.filter(
    (r) =>
      (!op("eq", "alert_key") || r.alert_key === op("eq", "alert_key")!.args[1]) &&
      (!op("eq", "id") || r.id === op("eq", "id")!.args[1]) &&
      (!op("is", "notified_at") || r.notified_at === null) &&
      (due === undefined || (typeof r.details.retryAt === "string" && r.details.retryAt < due)),
  );
  const update = op("update")?.args[0] as Partial<Row> | undefined;
  if (update) matching.forEach((r) => Object.assign(r, update));
  if (op("gte", "notified_at")) return { data: null, count: sentToday, error: null };
  return { data: op("maybeSingle") ? (matching[0] ?? null) : matching, error: null };
}

const at = (minutes: number) => new Date(Date.UTC(2026, 11, 24, 9, minutes));
const crash = (minutes = 0, message = "Asha Rao not found") =>
  reportCrash({ source: "server", error: new Error(message), route: "/[businessSlug]/crm", routeType: "render" }, at(minutes));

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv("VERCEL_ENV", "production");
  rows = [];
  sentToday = 0;
  h.emailOperators.mockReset().mockResolvedValue({ status: "sent" });
  h.client = createFakeSupabase({ query: respond });
  ({ reportCrash, crashesStillOpen } = await import("./crash-alerts"));
});
afterEach(() => vi.unstubAllEnvs());

describe("reportCrash", () => {
  it("emails operators once for a crash that keeps happening, without the error's text", async () => {
    await crash(0);
    await crash(20);
    await crash(40);
    expect(h.emailOperators).toHaveBeenCalledTimes(1);
    const [id, to, subject, body] = h.emailOperators.mock.calls[0]!;
    expect(id).toBe("crash-alert");
    expect(to).toEqual(["ops@example.org"]);
    expect(subject).toBe("[Critical] WonderArk crashed on /[businessSlug]/crm (Error)");
    expect(subject + body + JSON.stringify(rows)).not.toContain("Asha");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ notify_error: null, details: { lastAt: at(40).toISOString() } });
    expect(rows[0]!.notified_at).not.toBeNull();
  });

  it("emails a different crash separately", async () => {
    await crash(0);
    await crash(1, "Timed out");
    expect(h.emailOperators).toHaveBeenCalledTimes(2);
  });

  it("tries again after an hour when the email failed, and says why it didn't go", async () => {
    h.emailOperators.mockResolvedValueOnce({ status: "failed", reason: "Mailbox refused" });
    await crash(0);
    expect(rows[0]).toMatchObject({ notified_at: null, notify_error: "Mailbox refused" });
    await crash(30);
    expect(h.emailOperators).toHaveBeenCalledTimes(1);
    await crash(61);
    expect(h.emailOperators).toHaveBeenCalledTimes(2);
    expect(rows[0]!.notified_at).not.toBeNull();
  });

  it("never repeats an email whose outcome is unknown", async () => {
    h.emailOperators.mockResolvedValueOnce({ status: "unknown", reason: "Connection ended" });
    await crash(0);
    await crash(90);
    expect(h.emailOperators).toHaveBeenCalledTimes(1);
    expect(rows[0]).toMatchObject({ notified_at: null, notify_error: "Connection ended" });
  });

  it("doesn't try again when the owner switched the email off", async () => {
    h.emailOperators.mockResolvedValueOnce({ status: "off", reason: "Switched off" });
    await crash(0);
    await crash(90);
    expect(h.emailOperators).toHaveBeenCalledTimes(1);
    expect(rows[0]).toMatchObject({ notified_at: null, notify_error: "Switched off" });
  });

  it("stops at the daily limit but still records the crash", async () => {
    sentToday = 10;
    await crash();
    expect(h.emailOperators).not.toHaveBeenCalled();
    expect(rows[0]!.notify_error).toContain("limit of 10");
  });

  it("does nothing outside the live site", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    await crash();
    expect(rows).toEqual([]);
  });

  it("never throws when the database is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.client = createFakeSupabase({ query: () => ({ data: null, error: { message: "down" } }) });
    await expect(crash()).resolves.toBeUndefined();
    expect(h.emailOperators).not.toHaveBeenCalled();
  });
});

it("crashesStillOpen keeps a crash open until it has been quiet for a week", async () => {
  await crash(0);
  const days = (n: number) => new Date(at(0).getTime() + n * 86_400_000);
  expect((await crashesStillOpen(days(6))).map((a) => a.key)).toEqual([rows[0]!.alert_key]);
  expect(await crashesStillOpen(days(8))).toEqual([]);
});
