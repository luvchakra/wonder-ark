import { describe, expect, it } from "vitest";
import { computeSocialReplyWindow } from "./reply-window";

const NOW = new Date("2026-12-24T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
const row = (over: object) => ({
  id: "i",
  direction: "inbound" as const,
  interaction_type: "message",
  occurred_at: hoursAgo(1),
  external_actor_id: "cust-1",
  external_message_id: "m-1",
  status: "received" as const,
  metadata: {},
  ...over,
});
const comment = (hours: number) => row({ interaction_type: "comment", external_message_id: "c-1", occurred_at: hoursAgo(hours) });

describe("computeSocialReplyWindow (CRM-META-APP-01)", () => {
  it("allows a reply for 24 hours after the customer's message", () => {
    expect(computeSocialReplyWindow([row({ occurred_at: hoursAgo(23) })], NOW)).toMatchObject({ kind: "message", recipientHandle: "cust-1" });
    expect(computeSocialReplyWindow([row({ occurred_at: hoursAgo(25) })], NOW)).toEqual({ kind: "closed" });
  });

  it("offers one private reply for 7 days after a comment", () => {
    expect(computeSocialReplyWindow([comment(48)], NOW)).toMatchObject({ kind: "private_reply", commentId: "c-1" });
    expect(computeSocialReplyWindow([comment(24 * 7 + 1)], NOW)).toEqual({ kind: "closed" });
  });

  it("doesn't offer it again once sent, but does after a failure", () => {
    const reply = (status: string) => row({ direction: "outbound", status, metadata: { privateReplyTo: "c-1" } }) as never;
    expect(computeSocialReplyWindow([comment(2), reply("received")], NOW)).toEqual({ kind: "closed" });
    expect(computeSocialReplyWindow([comment(2), reply("failed")], NOW).kind).toBe("private_reply");
  });

  it("prefers the open chat over a newer comment, and nothing means closed", () => {
    expect(computeSocialReplyWindow([row({ occurred_at: hoursAgo(5) }), comment(1)], NOW).kind).toBe("message");
    expect(computeSocialReplyWindow([], NOW)).toEqual({ kind: "closed" });
  });
});
