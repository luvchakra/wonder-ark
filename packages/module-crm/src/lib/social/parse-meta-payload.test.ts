import { describe, expect, it } from "vitest";
import { metaAccountIds, parseMetaSocialPayload } from "./parse-meta-payload";

const entry = (over: object) => ({ object: "instagram", entry: [{ id: "ig-1", time: 1_790_000_000, ...over }] });
const message = (m: object, sender = "cust-1") => entry({ messaging: [{ sender: { id: sender }, timestamp: 1_790_000_000_000, message: { mid: "m-1", ...m } }] });

describe("parseMetaSocialPayload (CRM-META-APP-01)", () => {
  it("reads a direct message with Meta's own id and time", () => {
    const parsed = parseMetaSocialPayload(message({ text: "Price?" }));
    expect(parsed.provider).toBe("instagram");
    expect(parsed.events).toEqual([
      { kind: "message", externalAccountId: "ig-1", senderHandle: "cust-1", text: "Price?", externalMessageId: "m-1", occurredAt: new Date(1_790_000_000_000).toISOString() },
    ]);
  });

  it("never takes the business's own messages or comments as a customer's", () => {
    expect(parseMetaSocialPayload(message({ text: "Our reply", is_echo: true })).events).toEqual([]);
    expect(parseMetaSocialPayload(message({ text: "Our reply" }, "ig-1")).events).toEqual([]);
    expect(parseMetaSocialPayload(entry({ changes: [{ field: "comments", value: { id: "c", text: "Thanks!", from: { id: "ig-1" } } }] })).events).toEqual([]);
  });

  it("keeps a message that is only a photo", () => {
    expect(parseMetaSocialPayload(message({ attachments: [{ type: "image" }] })).events[0]).toMatchObject({ text: "[Image]" });
  });

  it("reads a comment, whose time is in seconds", () => {
    const { events } = parseMetaSocialPayload(entry({ changes: [{ field: "comments", value: { id: "c-1", text: "How much?", from: { id: "cust-1" }, media: { id: "p-1" } } }] }));
    expect(events).toEqual([
      { kind: "comment", externalAccountId: "ig-1", senderHandle: "cust-1", text: "How much?", commentId: "c-1", mediaId: "p-1", occurredAt: new Date(1_790_000_000_000).toISOString() },
    ]);
  });

  it("survives junk", () => {
    for (const junk of [null, {}, { entry: [{}] }]) {
      expect(parseMetaSocialPayload(junk).events).toEqual([]);
      expect(metaAccountIds(junk)).toEqual([]);
    }
  });
});
