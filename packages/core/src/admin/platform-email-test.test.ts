import { beforeEach, describe, expect, it, vi } from "vitest";

/** PLATFORM-P1-14.4: the Keys page's "Send test email". */
const h = vi.hoisted(() => ({ requireSuperadmin: vi.fn(), send: vi.fn(), sender: vi.fn(), load: vi.fn() }));
vi.mock("../rbac/platform-admin", () => ({ requireSuperadmin: h.requireSuperadmin }));
vi.mock("../email/platform-mailer", () => ({ distinctSubject: (s: string) => s, sendPlatformEmail: h.send, platformSender: h.sender }));
vi.mock("./platform-key-store", () => ({ loadPlatformKeys: h.load }));

import { sendPlatformTestEmail } from "./platform-email-test";

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "info").mockImplementation(() => {});
  h.send.mockResolvedValue({ status: "sent", messageId: "<m1>" });
  h.sender.mockResolvedValue({ fromEmail: "hello@example.org", fromName: "WonderArk" });
});

describe("sendPlatformTestEmail", () => {
  it("is refused to anyone but a superadmin, and sends nothing", async () => {
    h.requireSuperadmin.mockRejectedValue(new Error("Forbidden"));
    await expect(sendPlatformTestEmail({ to: "me@example.org" })).rejects.toThrow("Forbidden");
    expect(h.load).not.toHaveBeenCalled();
    expect(h.send).not.toHaveBeenCalled();
  });

  it("rereads the saved mailbox, then sends one message to the address typed", async () => {
    expect(await sendPlatformTestEmail({ to: " me@example.org " })).toEqual({ status: "sent", to: "me@example.org", from: "hello@example.org" });
    expect(h.load).toHaveBeenCalledWith({ force: true });
    expect(h.load.mock.invocationCallOrder[0]).toBeLessThan(h.send.mock.invocationCallOrder[0]!);
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(h.send.mock.calls[0]![0]).toMatchObject({ to: "me@example.org" });
  });

  it.each(["", "not an address", "a@example.org, b@example.org", "a@example.org\nBcc: b@example.org"])("refuses %j and sends nothing", async (to) => {
    expect(await sendPlatformTestEmail({ to })).toEqual({ status: "failed", reason: "Enter one email address." });
    expect(h.send).not.toHaveBeenCalled();
  });

  it.each(["failed", "unknown"] as const)("reports a %s outcome as it is, without trying again", async (status) => {
    h.send.mockResolvedValue({ status, reason: "The mail server refused the sign-in." });
    expect(await sendPlatformTestEmail({ to: "me@example.org" })).toEqual({ status, reason: "The mail server refused the sign-in." });
    expect(h.send).toHaveBeenCalledTimes(1);
  });

  it("does not log the address", async () => {
    await sendPlatformTestEmail({ to: "me@example.org" });
    expect(JSON.stringify(vi.mocked(console.info).mock.calls)).not.toContain("me@example.org");
  });
});
