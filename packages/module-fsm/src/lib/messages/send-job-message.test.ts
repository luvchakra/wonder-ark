import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ send: vi.fn(async (_: Record<string, unknown>) => ({ status: "sent" })), inbound: null as string | null }));
vi.mock("@cofounderai/core/licensing/queries", () => ({ requireModule: async () => {} }));
const client = () => ({
  auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
  from: (table: string) => {
    const rows: Record<string, unknown> = {
      businesses: { name: "Acme", website: null, contact_email: "hello@acme.example" },
      parties: { email: "customer@example.com" },
      jobs: { id: "j1", customer_party_id: "p1", party_id: "p1" },
    };
    const q: Record<string, unknown> = {
      maybeSingle: async () => ({ data: rows[table] ?? { id: "x1" }, error: null }),
      single: async () => ({ data: rows[table] ?? { id: "x1" }, error: null }),
      then: (resolve: (r: unknown) => unknown) => resolve({ data: [], error: null }),
    };
    for (const m of ["select", "eq", "is", "insert", "update", "order", "limit"]) q[m] = () => q;
    return q;
  },
});
vi.mock("@cofounderai/core/db/server", () => ({ createClient: async () => client() }));
vi.mock("../../db/server", () => ({ createClient: async () => client() }));
vi.mock("@cofounderai/core/admin/platform-key-store", () => ({ platformKey: async () => h.inbound }));
vi.mock("@cofounderai/core/email/platform-mailer", async (original) => ({
  ...(await original<typeof import("@cofounderai/core/email/platform-mailer")>()),
  platformSender: async () => ({ fromEmail: "shared@example.com" }),
  sendPlatformEmail: h.send,
}));

import { sendJobMessage } from "./mutations";

beforeEach(() => h.send.mockClear());

// ARK-43
it("sends the customer's reply to the business while nothing reads the shared mailbox", async () => {
  h.inbound = null;
  await sendJobMessage("b1", "j1", "Hello").catch(() => {});
  expect(h.send.mock.calls[0]![0]).toMatchObject({ fromName: "Acme via WonderArk", replyTo: "hello@acme.example" });
});

it("keeps the reply on the shared mailbox once replies are filed on the job from there", async () => {
  h.inbound = "set";
  await sendJobMessage("b1", "j1", "Hello").catch(() => {});
  expect(h.send.mock.calls[0]![0]).not.toHaveProperty("replyTo");
  expect(h.send.mock.calls[0]![0].html).toContain("mailto:shared@example.com");
});
