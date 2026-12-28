/** ARK-43: what the server does around core.delete_account, and the email afterwards. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rpc: vi.fn(), list: vi.fn(), remove: vi.fn(), send: vi.fn(), sender: vi.fn(), offList: vi.fn() }));
vi.mock("../db/admin", () => ({ createAdminClient: () => ({ rpc: h.rpc, from: (table: string) => ({ delete: () => ({ eq: (column: string, value: string) => h.offList(table, column, value) }) }), storage: { from: () => ({ list: h.list, remove: h.remove }) } }) }));
vi.mock("../email/platform-mailer", () => ({ platformSender: h.sender, sendPlatformEmail: h.send }));

const { accountDeletionPlan, cleanUpDeletedAccount, deleteAccount } = await import("./delete-account");
const me = { id: "u1", email: "me@example.com" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  h.sender.mockResolvedValue({ fromEmail: "hello@example.com", fromName: "WonderArk" });
  h.send.mockResolvedValue({ status: "sent", messageId: null });
  h.offList.mockResolvedValue({ error: null });
  h.list.mockResolvedValue({ data: [{ name: "a.png" }] });
});

describe("deleteAccount", () => {
  it("reports what the database did to each business", async () => {
    h.rpc.mockResolvedValue({ data: [{ business_id: "b1", name: "Solo", outcome: "close" }], error: null });
    expect(await deleteAccount(me)).toEqual({ ok: true, plan: [{ name: "Solo", outcome: "close" }] });
    expect(h.rpc).toHaveBeenCalledWith("delete_account", { p_user: "u1" });
  });

  it("never reports a refusal or a failure as a deletion", async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: { code: "22023" } });
    expect(await deleteAccount(me)).toMatchObject({ ok: false, error: expect.stringContaining("Transfer ownership") });
    h.rpc.mockResolvedValueOnce({ data: null, error: { code: "XX000", message: "internal detail" } });
    const failed = await deleteAccount(me);
    expect(failed).toMatchObject({ ok: false, error: expect.stringContaining("Nothing was changed") });
    expect(JSON.stringify(failed)).not.toContain("internal detail");
  });

  it("refuses a platform admin named in the deployment's list without asking the database", async () => {
    vi.stubEnv("PLATFORM_ADMIN_EMAILS", "me@example.com");
    expect((await deleteAccount(me)).ok).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("doesn't guess a plan it couldn't read", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "XX000" } });
    await expect(accountDeletionPlan("u1")).rejects.toBeTruthy();
  });
});

describe("cleanUpDeletedAccount", () => {
  it("emails the person, names the businesses that were switched off, and removes their photos", async () => {
    await cleanUpDeletedAccount({ ...me, plan: [{ name: "Solo <b>", outcome: "close" }, { name: "Shared", outcome: "leave" }] });
    const sent = h.send.mock.calls[0]![0];
    expect(sent).toMatchObject({ to: "me@example.com", subject: "Your WonderArk account was deleted" });
    expect(sent.text).toContain("- Solo <b>");
    expect(sent.text).not.toContain("Shared");
    expect(sent.html).toContain("Solo &lt;b&gt;");
    expect(h.remove).toHaveBeenCalledWith(["u1/a.png"]);
    expect(h.offList).toHaveBeenCalledWith("waitlist", "email", "me@example.com");
  });

  it("still removes the photos when the email fails, and never throws", async () => {
    h.send.mockRejectedValue(new Error("down"));
    h.offList.mockRejectedValue(new Error("down"));
    await cleanUpDeletedAccount({ ...me, plan: [] });
    expect(h.remove).toHaveBeenCalled();
  });
});
