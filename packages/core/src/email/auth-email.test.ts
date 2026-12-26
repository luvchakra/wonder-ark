import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BRAND, setBrand } from "../lib/brand";

const h = vi.hoisted(() => ({ calls: [] as unknown[][], rows: [] as unknown[], send: vi.fn(async (_: { to: string; subject: string; html: string; text: string }) => ({ status: "sent", messageId: null }) as { status: string; messageId?: null; reason?: string }) }));
vi.mock("../db/admin", () => ({
  createAdminClient: () => ({
    from: () => {
      const query: Record<string, unknown> = { then: (done: (r: unknown) => void) => done({ data: h.rows, error: null }) };
      for (const m of ["update", "eq", "gte", "select"]) query[m] = (...args: unknown[]) => (h.calls.push([m, ...args]), query);
      return query;
    },
  }),
}));
vi.mock("../brand/load", () => ({ ensureBrand: async () => {} }));
vi.mock("../site", () => ({ SITE_URL: "https://ark.example.com" }));
vi.mock("./platform-mailer", async (original) => ({
  ...(await original<typeof import("./platform-mailer")>()),
  platformSender: async () => ({ fromEmail: "a@example.com", fromName: "WonderArk" }),
  sendPlatformEmail: h.send,
}));

import { authEmails, claimAuthEmail, finishAuthEmail, readAuthEmail, sendAuthEmail } from "./auth-email";

const payload = (type: string, data: Record<string, string> = {}, user: Record<string, string> = {}) =>
  readAuthEmail(JSON.stringify({ user: { email: "me@example.com", ...user }, email_data: { token: "123456", token_hash: "pkce_abc", redirect_to: "https://ark.example.com/auth/callback?next=/dashboard", email_action_type: type, ...data } }))!;
const linkOf = (type: string, redirect_to: string) => authEmails(payload(type, { redirect_to }))![0]!.action!.url;

beforeEach(() => {
  h.send.mockClear();
  h.calls = [];
  h.rows = [];
  vi.stubEnv("BASE_APP_HOST", "ark.example.com");
});
afterEach(() => {
  setBrand(undefined);
  vi.unstubAllEnvs();
});

const ID = "01234567-89ab-4cde-8f01-23456789abcd";

describe("the queue row", () => {
  it("is claimed by its id and exact content, only while it is waiting and recent", async () => {
    const now = Date.parse("2026-12-26T07:10:00Z");
    h.rows = [{ id: ID }];
    expect(await claimAuthEmail(ID, "{}", now)).toBe(true);
    expect(h.calls).toEqual([
      ["update", { status: "sending" }],
      ["eq", "id", ID],
      ["eq", "body_sha256", "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a"],
      ["eq", "status", "queued"],
      ["gte", "created_at", "2026-12-26T07:00:00.000Z"],
      ["select", "id"],
    ]);
  });

  it("refuses an id that isn't there, and never looks up one that can't be", async () => {
    expect(await claimAuthEmail(ID, "{}")).toBe(false);
    h.calls = [];
    expect(await claimAuthEmail(null, "{}")).toBe(false);
    expect(await claimAuthEmail("1 or 1=1", "{}")).toBe(false);
    expect(h.calls).toEqual([]);
  });

  it("keeps the Message-ID of a sent email and the reason for one that wasn't", async () => {
    await finishAuthEmail(ID, { status: "sent", messageId: "<m1>" });
    expect(h.calls[0]![1]).toMatchObject({ status: "sent", message_id: "<m1>" });
    h.calls = [];
    await finishAuthEmail(ID, { status: "failed", reason: "refused" });
    expect(h.calls[0]![1]).toMatchObject({ status: "failed", reason: "refused" });
  });
});

describe("the link", () => {
  it("returns to the address that asked, when it is ours", () => {
    expect(linkOf("signup", "https://ark.example.com/auth/callback?next=/dashboard")).toBe("https://ark.example.com/auth/callback?next=%2Fdashboard&token_hash=pkce_abc&type=email");
    expect(linkOf("recovery", "https://acme.ark.example.com/auth/callback?next=/reset-password")).toMatch(/^https:\/\/acme\.ark\.example\.com\/auth\/callback\?next=%2Freset-password&token_hash=pkce_abc&type=recovery$/);
  });

  it.each(["https://evil.example/auth/callback", "https://evilark.example.com/auth/callback", "http://ark.example.com/auth/callback", "https://ark.example.com/elsewhere", "https://me:pw@ark.example.com/auth/callback", "", "javascript:alert(1)"])(
    "never carries the token to %s",
    (redirect) => {
      expect(linkOf("recovery", redirect)).toBe("https://ark.example.com/auth/callback?next=%2Freset-password&token_hash=pkce_abc&type=recovery");
    },
  );
});

describe("sendAuthEmail", () => {
  it("uses the published name, a subject of its own, and no picture from the web", async () => {
    setBrand({ ...DEFAULT_BRAND, name: "Renamed" });
    expect((await sendAuthEmail(payload("signup"))).status).toBe("sent");
    const email = h.send.mock.calls[0]![0];
    expect(email.to).toBe("me@example.com");
    expect(email.subject).toMatch(/^Confirm your email for Renamed · .+ IST$/);
    expect(email.html).not.toMatch(/WonderArk|<img|display:none/);
    expect(email.text).toContain("token_hash=pkce_abc");
  });

  it("writes to both addresses when the sign-in email changes", async () => {
    const emails = authEmails(payload("email_change", { token_hash_new: "for_current" }, { new_email: "new@example.com" }))!;
    expect(emails.map((e) => [e.to, new URL(e.action!.url).searchParams.get("token_hash")])).toEqual([["me@example.com", "for_current"], ["new@example.com", "pkce_abc"]]);
  });

  it("writes the password-changed notice, which has no link", () => {
    expect(authEmails(payload("password_changed_notification", { token_hash: "" }))![0]!.action).toBeUndefined();
  });

  it("says so when it is asked for a kind nobody wrote, or the mailbox refuses", async () => {
    expect((await sendAuthEmail(payload("something_new"))).status).toBe("failed");
    expect(h.send).not.toHaveBeenCalled();
    h.send.mockResolvedValueOnce({ status: "failed", reason: "no" });
    expect((await sendAuthEmail(payload("recovery"))).status).toBe("failed");
  });

  it("reads nothing from a malformed payload", () => {
    expect(readAuthEmail("not json")).toBeNull();
    expect(readAuthEmail('{"user":{}}')).toBeNull();
  });
});
