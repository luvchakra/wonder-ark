import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BRAND, setBrand } from "../lib/brand";

const h = vi.hoisted(() => ({ send: vi.fn(async (_: { to: string; subject: string; html: string; text: string }) => ({ status: "sent", messageId: null }) as { status: string; messageId?: null; reason?: string }) }));
vi.mock("../brand/load", () => ({ ensureBrand: async () => {} }));
vi.mock("../site", () => ({ SITE_URL: "https://ark.example.com" }));
vi.mock("./platform-mailer", async (original) => ({
  ...(await original<typeof import("./platform-mailer")>()),
  platformSender: async () => ({ fromEmail: "a@example.com", fromName: "WonderArk" }),
  sendPlatformEmail: h.send,
}));

import { authEmails, readAuthEmail, sendAuthEmail, signedByAuth } from "./auth-email";

const SECRET = `v1,whsec_${Buffer.from("a-secret-of-enough-bytes").toString("base64")}`;
const NOW = Date.parse("2026-12-26T07:01:05Z");
const sign = (body: string, at = NOW / 1000, key = "a-secret-of-enough-bytes") =>
  new Headers({ "webhook-id": "m1", "webhook-timestamp": String(at), "webhook-signature": `v1,${createHmac("sha256", key).update(`m1.${at}.${body}`).digest("base64")}` });

const payload = (type: string, data: Record<string, string> = {}, user: Record<string, string> = {}) =>
  readAuthEmail(JSON.stringify({ user: { email: "me@example.com", ...user }, email_data: { token: "123456", token_hash: "pkce_abc", redirect_to: "https://ark.example.com/auth/callback?next=/dashboard", email_action_type: type, ...data } }))!;
const linkOf = (type: string, redirect_to: string) => authEmails(payload(type, { redirect_to }))![0]!.action!.url;

beforeEach(() => {
  h.send.mockClear();
  vi.stubEnv("BASE_APP_HOST", "ark.example.com");
});
afterEach(() => {
  setBrand(undefined);
  vi.unstubAllEnvs();
});

describe("signedByAuth", () => {
  it("accepts only our signature, unchanged and recent", () => {
    expect(signedByAuth(sign("{}"), "{}", SECRET, NOW)).toBe(true);
    expect(signedByAuth(sign("{}"), '{"changed":1}', SECRET, NOW)).toBe(false);
    expect(signedByAuth(sign("{}", NOW / 1000, "another-secret-entirely!"), "{}", SECRET, NOW)).toBe(false);
    expect(signedByAuth(sign("{}", NOW / 1000 - 301), "{}", SECRET, NOW)).toBe(false);
    expect(signedByAuth(new Headers(), "{}", SECRET, NOW)).toBe(false);
  });

  it("refuses everything while no secret, or one too short, is set", () => {
    expect(signedByAuth(sign("{}", NOW / 1000, ""), "{}", undefined, NOW)).toBe(false);
    expect(signedByAuth(sign("{}", NOW / 1000, "short"), "{}", `whsec_${Buffer.from("short").toString("base64")}`, NOW)).toBe(false);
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
