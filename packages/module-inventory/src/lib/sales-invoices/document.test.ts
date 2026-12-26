import { beforeEach, describe, expect, it, vi } from "vitest";

const sendPlatformEmail = vi.hoisted(() => vi.fn());
const requirePermission = vi.hoisted(() => vi.fn());
const requireModule = vi.hoisted(() => vi.fn());
const loadInvoiceView = vi.hoisted(() => vi.fn());
const writeAuditLog = vi.hoisted(() => vi.fn());
const party = vi.hoisted(() => ({ email: "buyer@example.com" as string | null }));

vi.mock("@cofounderai/core/email/platform-mailer", () => ({ distinctSubject: (s: string) => s, onBehalfOf: (name: string, replyTo?: string | null) => ({ fromName: `${name} via WonderArk`, ...(replyTo ? { replyTo } : {}) }), 
  EMAIL_NOT_SET_UP: "not set up",
  platformSender: async () => ({ fromEmail: "platform@example.com", fromName: "Platform" }),
  sendPlatformEmail,
}));
vi.mock("@cofounderai/core/rbac/require-permission", () => ({ requirePermission }));
vi.mock("@cofounderai/core/licensing/queries", () => ({ requireModule }));
vi.mock("@cofounderai/core/documents/invoice-loader", () => ({ loadInvoiceView }));
vi.mock("@cofounderai/core/audit/mutations", () => ({ writeAuditLog }));
vi.mock("@cofounderai/core/db/admin", () => ({ createAdminClient: () => "admin-client" }));
vi.mock("@cofounderai/core/db/server", () => {
  const chain = (row: unknown) => {
    const c: Record<string, unknown> = {};
    for (const m of ["select", "eq"]) c[m] = () => c;
    c.single = async () => ({ data: row, error: null });
    return c;
  };
  return { createClient: async () => ({ from: (t: string) => chain(t === "parties" ? party : { party_id: "p" }) }) };
});

import { createInvoiceLinkToken } from "@cofounderai/core/documents/invoice-link";
import { emailSalesInvoice, getPublicSalesInvoice } from "./document";

const B = "11111111-1111-4111-8111-111111111111";
const I = "22222222-2222-4222-8222-222222222222";

describe("sales invoice by email (SP-7)", () => {
  beforeEach(() => {
    vi.stubEnv("API_KEY_ENCRYPTION_SECRET", Buffer.alloc(32, 7).toString("base64"));
    for (const mock of [sendPlatformEmail, requirePermission, requireModule, loadInvoiceView, writeAuditLog]) mock.mockReset();
    sendPlatformEmail.mockResolvedValue({ status: "sent", messageId: null });
    loadInvoiceView.mockResolvedValue({ number: "INV/26-27/0001", seller: { name: "Seller", email: "shop@example.com", website: null } });
    party.email = "buyer@example.com";
  });

  it("sends the customer on record a link that opens this invoice, and audits it", async () => {
    await expect(emailSalesInvoice(B, I)).resolves.toEqual({ to: "buyer@example.com" });
    expect(requireModule).toHaveBeenCalledWith(B, "inventory");
    expect(requirePermission).toHaveBeenCalledWith(B, "invoices.edit");
    const mail = sendPlatformEmail.mock.calls[0]![0];
    expect(mail).toMatchObject({ to: "buyer@example.com", replyTo: "shop@example.com" });
    const token = /\/p\/invoice\/(\S+)/.exec(mail.text)![1]!;
    await getPublicSalesInvoice(token);
    expect(loadInvoiceView).toHaveBeenLastCalledWith("admin-client", B, I, "inventory");
    expect(writeAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "document.emailed", entityId: I }));
  });

  it("sends nothing without the licence, the permission, the invoice or an address", async () => {
    requireModule.mockRejectedValueOnce(new Error("no licence"));
    await expect(emailSalesInvoice(B, I)).rejects.toThrow("no licence");
    requirePermission.mockRejectedValueOnce(new Error("no permission"));
    await expect(emailSalesInvoice(B, I)).rejects.toThrow("no permission");
    loadInvoiceView.mockResolvedValueOnce(null);
    await expect(emailSalesInvoice(B, I)).rejects.toThrow("Invoice not found");
    party.email = null;
    await expect(emailSalesInvoice(B, I)).rejects.toThrow("no email address");
    expect(sendPlatformEmail).not.toHaveBeenCalled();
  });

  it("never calls a failed or unconfirmed email sent", async () => {
    sendPlatformEmail.mockResolvedValueOnce({ status: "failed", reason: "refused" });
    await expect(emailSalesInvoice(B, I)).rejects.toThrow("refused");
    expect(writeAuditLog).not.toHaveBeenCalled();
    sendPlatformEmail.mockResolvedValueOnce({ status: "unknown", reason: "may have been sent" });
    await expect(emailSalesInvoice(B, I)).rejects.toThrow("may have been sent");
    expect(sendPlatformEmail).toHaveBeenCalledTimes(2);
  });

  it("reads nothing for a link that wasn't signed here", async () => {
    await expect(getPublicSalesInvoice(`${createInvoiceLinkToken(B, I)}x`)).resolves.toBeNull();
    expect(loadInvoiceView).not.toHaveBeenCalled();
  });
});
