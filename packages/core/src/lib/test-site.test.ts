import { afterEach, describe, expect, it, vi } from "vitest";
import { sendViaSmtp } from "../email/smtp";
import { TEST_SITE_NOT_SENT, isTestSite } from "./test-site";

afterEach(() => vi.unstubAllEnvs());

describe("ARK-01: the test site", () => {
  it("is any preview deployment, and never the live site or a local run", () => {
    expect(isTestSite({ VERCEL_ENV: "preview" })).toBe(true);
    expect(isTestSite({ VERCEL_ENV: "production" })).toBe(false);
    expect(isTestSite({})).toBe(false);
  });

  const mailbox = { host: "smtp.example.com", port: 465, username: "u", password: "p" };
  const email = { fromName: "A", fromEmail: "a@example.com", to: "b@example.com", subject: "s", text: "t", html: "t" };
  const lookup = async () => [{ address: "93.184.216.34", family: 4 }];

  it("never opens a connection to a mail server", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    const createTransport = vi.fn();
    expect(await sendViaSmtp(mailbox, email, { lookup, createTransport })).toEqual({ status: "failed", reason: TEST_SITE_NOT_SENT });
    expect(createTransport).not.toHaveBeenCalled();
  });

  it("still sends from the live site", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    const createTransport = () => ({ sendMail: async () => ({ messageId: "<1>", accepted: ["b@example.com"], rejected: [] }) });
    expect(await sendViaSmtp(mailbox, email, { lookup, createTransport })).toEqual({ status: "sent", messageId: "<1>" });
  });
});
