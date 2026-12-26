import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ signed: true, payload: { email_data: { email_action_type: "signup" } } as unknown, send: vi.fn(), alert: vi.fn(), later: [] as (() => Promise<unknown>)[] }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (fn: () => Promise<unknown>) => void h.later.push(fn) }));
vi.mock("@cofounderai/core/admin/crash-alerts", () => ({ reportCrash: h.alert }));
vi.mock("@cofounderai/core/admin/platform-key-store", () => ({ platformKey: async () => "secret" }));
vi.mock("@cofounderai/core/email/auth-email", () => ({ signedByAuth: () => h.signed, readAuthEmail: () => h.payload, sendAuthEmail: h.send }));

import { POST } from "./route";

const post = (sentAt = Date.now()) =>
  POST(new Request("https://ark.example.com/api/webhooks/auth-email", { method: "POST", body: "{}", headers: { "webhook-timestamp": String(Math.ceil(sentAt / 1000)) } }));

beforeEach(() => {
  h.signed = true;
  h.payload = { email_data: { email_action_type: "signup" } };
  h.later = [];
  h.alert.mockReset();
  h.send.mockReset().mockResolvedValue({ status: "sent", messageId: "<id@example.com>" });
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("Supabase's Send Email Hook", () => {
  it("sends nothing for a caller that isn't Supabase", async () => {
    h.signed = false;
    expect((await post()).status).toBe(401);
    expect(h.send).not.toHaveBeenCalled();
  });

  it("answers 200 once the email is sent, and 400 to a payload it can't read", async () => {
    expect((await post()).status).toBe(200);
    await h.later[0]!();
    expect(h.alert).not.toHaveBeenCalled();
    expect(console.info).toHaveBeenCalledWith("[auth-email] signup: accepted by the mail server, <id@example.com>");
    h.payload = null;
    expect((await post()).status).toBe(400);
  });

  it("returns a failure known in time, never as something Supabase would retry", async () => {
    h.send.mockResolvedValue({ status: "failed", reason: "The mail server couldn't be reached." });
    const response = await post();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: { http_code: 500, message: "The email couldn't be sent. Try again in a few minutes." } });
  });

  it("does not report an unknown outcome as a failure, so nobody sends it again", async () => {
    h.send.mockResolvedValue({ status: "unknown", reason: "ended early" });
    expect((await post()).status).toBe(200);
  });

  it("answers before Supabase gives up on a slow mail server, then tells operators it failed", async () => {
    vi.useFakeTimers();
    let finish: (result: unknown) => void = () => {};
    h.send.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const answer = post();
    await vi.advanceTimersByTimeAsync(3_000);
    expect((await answer).status).toBe(200);
    vi.useRealTimers();
    finish({ status: "failed", reason: "too slow" });
    await h.later[0]!();
    expect(console.error).toHaveBeenCalledWith("[auth-email] signup: failed. too slow");
    expect(h.alert).toHaveBeenCalledWith(expect.objectContaining({ route: "/api/webhooks/auth-email", error: expect.objectContaining({ name: "AccountEmailNotSent" }) }));
  });

  it("answers at once when starting the server already used up the time", async () => {
    h.send.mockReturnValue(new Promise(() => {}));
    const began = Date.now();
    expect((await post(began - 4_000)).status).toBe(200);
    expect(Date.now() - began).toBeLessThan(500);
    expect(h.later).toHaveLength(1);
  });
});
