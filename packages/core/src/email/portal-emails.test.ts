/** PLATFORM-P1-07.4: the owner's address for operator emails, from the WonderApps portal. No
 * test calls the portal or a mail server: `fetch` and the mailer are stand-ins. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.hoisted(() => vi.fn());
vi.mock("./platform-mailer", () => ({
  EMAIL_NOT_SET_UP: "not set up",
  platformSender: async () => ({ fromEmail: "hello@example.org", fromName: "WonderArk" }),
  sendPlatformEmail: send,
}));
vi.mock("../db/admin", () => ({ createAdminClient: () => ({}) }));

const { portalRecipients, publishPortalEmails } = await import("./portal-emails");
const { emailOperators } = await import("./operator-email");

const KEY = "k".repeat(43);
const OWN = ["ops@example.org"];
const portal = vi.fn();
const answer = (body: unknown, status = 200) => portal.mockResolvedValue(new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("PORTAL_EMAIL_KEY", KEY);
  vi.stubGlobal("fetch", portal);
  portal.mockReset();
  send.mockReset().mockResolvedValue({ status: "sent", messageId: null });
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("portalRecipients", () => {
  it("asks the portal with the key and uses exactly the addresses it gives", async () => {
    answer({ ok: true, to: ["new@example.org"] });
    expect(await portalRecipients("crash-alert", OWN)).toEqual(["new@example.org"]);
    const [url, init] = portal.mock.calls[0]!;
    expect(url).toBe("https://wonderapps.biz/api/app-emails");
    expect(init.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(init.body)).toEqual({ send: "crash-alert" });
    expect(init.redirect).toBe("error");
  });

  it.each([
    ["an error", { ok: false }, 500],
    ["a refusal", { ok: false }, 401],
    ["a page instead of an answer", "<html>", 200],
    ["no list", { ok: true }, 200],
    ["something that isn't an address", { ok: true, to: ["new@example.org", "x\nBcc: y@example.org"] }, 200],
  ])("uses WonderArk's own setting on %s", async (_name, body, status) => {
    answer(body, status);
    expect(await portalRecipients("health-alert", OWN)).toEqual(OWN);
  });

  it("uses WonderArk's own setting when nothing comes back in 4 seconds, and logs no key or address", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    portal.mockRejectedValue(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
    expect(await portalRecipients("health-alert", OWN)).toEqual(OWN);
    expect(timeout).toHaveBeenCalledWith(4_000);
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/kkkk|example\.org/);
  });

  it.each([
    ["the test site", "preview", KEY],
    ["a computer or a test run", "", KEY],
    ["a site without the key", "production", ""],
  ])("never calls the portal from %s", async (_name, env, key) => {
    vi.stubEnv("VERCEL_ENV", env);
    vi.stubEnv("PORTAL_EMAIL_KEY", key);
    expect(await portalRecipients("crash-alert", OWN)).toEqual(OWN);
    expect(await publishPortalEmails(OWN)).toBe("not set up");
    expect(portal).not.toHaveBeenCalled();
  });
});

describe("emailOperators", () => {
  it("sends one email to the portal's addresses, asking once", async () => {
    answer({ ok: true, to: ["a@example.org", "b@example.org"] });
    expect(await emailOperators("health-alert", OWN, "Subject", "Body")).toEqual({ status: "sent" });
    expect(portal).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0].to).toEqual(["a@example.org", "b@example.org"]);
  });

  it("sends nothing when the owner switched the email off", async () => {
    answer({ ok: true, to: [] });
    expect((await emailOperators("health-alert", OWN, "Subject", "Body")).status).toBe("off");
    expect(send).not.toHaveBeenCalled();
  });
});

describe("publishPortalEmails", () => {
  it("lists the operator emails with their present addresses, and the others as fixed", async () => {
    answer({ ok: true });
    expect(await publishPortalEmails(OWN)).toBe("published");
    const { emails } = JSON.parse(portal.mock.calls[0]![1].body) as { emails: { id: string; to?: string[]; fixed?: string }[] };
    expect(emails.filter((email) => email.to).map((email) => email.id)).toEqual(["crash-alert", "health-alert"]);
    for (const email of emails) expect(Boolean(email.to), email.id).toBe(!email.fixed);
    expect(emails.find((email) => email.id === "account-emails")?.fixed).toBe("Goes to the address of the account");
  });

  it("says when the portal refused the list, without throwing", async () => {
    answer({ ok: false }, 401);
    expect(await publishPortalEmails(OWN)).toBe("failed");
  });
});
