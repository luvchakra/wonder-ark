/** HUB-35: Gmail folds a second email with the same subject, hiding its button. */
import { expect, it, vi } from "vitest";

const send = vi.hoisted(() => vi.fn(async (_: { subject: string; html: string }) => ({ status: "sent" })));
vi.mock("../email/platform-mailer", async (original) => ({
  ...(await original<typeof import("../email/platform-mailer")>()),
  platformSender: async () => ({ fromEmail: "a@example.com" }),
  sendPlatformEmail: send,
}));
vi.mock("../db/admin", () => ({
  createAdminClient: () => {
    const q: Record<string, unknown> = { maybeSingle: async () => ({ data: { name: "Acme", email: "member@example.com" }, error: null }) };
    q.single = q.maybeSingle;
    q.auth = { admin: { getUserById: async () => ({ data: { user: { email: "member@example.com" } } }) } };
    for (const m of ["from", "select", "eq", "in", "is"]) q[m] = () => q;
    return q;
  },
}));

import { sendMemberEmail } from "./event-handlers";

it("gives each role-change email its own subject, and keeps the time out of the heading", async () => {
  vi.useFakeTimers({ now: new Date("2026-12-26T07:01:05Z"), toFake: ["Date"] });
  const event = { id: "e", type: "member.role_changed", business_id: "b", payload: { user_id: "u", role_name: "Accountant" } } as never;
  await sendMemberEmail(event);
  vi.setSystemTime(new Date("2026-12-26T07:09:05Z"));
  await sendMemberEmail(event);
  vi.useRealTimers();
  const [first, second] = send.mock.calls.map(([email]) => email);
  expect(first!.subject).toBe("Your role in Acme changed · 26 Dec, 12:31:05 pm IST");
  expect(second!.subject).not.toBe(first!.subject);
  expect(first!.html).not.toContain("IST");
});
