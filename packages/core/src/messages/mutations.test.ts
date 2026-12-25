import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

/** An emailed reply arrives with no signed-in user, so everything it writes has to go through
 * the client the webhook hands over; the session client has no rights then. */
const { createClient } = vi.hoisted(() => ({ createClient: vi.fn(() => Promise.reject(new Error("no session"))) }));
vi.mock("../db/server", () => ({ createClient }));

import { inboundEmailKey } from "./inbound-key";
import { getOrCreateThread, postInboundMessageOnce, postMessage } from "./mutations";

function fakeClient() {
  const inserted: { table: string; row: Record<string, unknown> }[] = [];
  const from = (table: string) => {
    let row: Record<string, unknown> | null = null;
    const query = {
      select: () => query,
      eq: () => query,
      update: () => query,
      insert: (values: Record<string, unknown>) => {
        row = { id: `${table}-1`, ...values };
        inserted.push({ table, row: values });
        return query;
      },
      maybeSingle: async () => ({ data: null, error: null }),
      single: async () => ({ data: row, error: null }),
    };
    return query;
  };
  return { client: { from } as unknown as SupabaseClient, inserted };
}

describe("messages written without a signed-in user", () => {
  it("creates the thread and the message through the given client", async () => {
    const { client, inserted } = fakeClient();
    const thread = await getOrCreateThread("b1", "job", "j1", undefined, client);
    await postMessage({ businessId: "b1", threadId: thread.id, direction: "inbound", body: " Running late ", fromAddress: "a@example.com" }, client);
    expect(inserted.map((i) => i.table)).toEqual(["threads", "messages"]);
    expect(inserted[1]!.row).toMatchObject({ thread_id: "threads-1", body: "Running late", status: "received", created_by: null });
    expect(createClient).not.toHaveBeenCalled();
  });
});

describe("an email delivered twice (ARK-38)", () => {
  /** Holds rows, and refuses a second one with the same unique key as the database does. */
  function uniqueClient(keys: Record<string, string[]>) {
    const tables: Record<string, Record<string, unknown>[]> = { threads: [], messages: [] };
    let hideNextFind = false;
    const from = (table: string) => {
      const match: Record<string, unknown> = {};
      const same = (a: Record<string, unknown>, b: Record<string, unknown>, columns: string[]) => columns.every((c) => a[c] === b[c]);
      const find = async () => {
        const hidden = hideNextFind;
        hideNextFind = false;
        return { data: hidden ? null : (tables[table]!.find((r) => same(r, match, Object.keys(match))) ?? null), error: null };
      };
      const query = {
        select: () => query,
        update: () => query,
        eq: (column: string, value: unknown) => ((match[column] = value), query),
        maybeSingle: find,
        insert: (row: Record<string, unknown>) => ({
          select: () => ({
            single: async () => {
              if (tables[table]!.some((r) => same(r, row, keys[table]!))) return { data: null, error: { code: "23505" } };
              const stored = { id: `${table}-${tables[table]!.length + 1}`, ...row };
              tables[table]!.push(stored);
              return { data: stored, error: null };
            },
          }),
        }),
      };
      return query;
    };
    return { client: { from } as unknown as SupabaseClient, tables, hideNext: () => (hideNextFind = true) };
  }
  const keys = { threads: ["business_id", "entity_type", "entity_id"], messages: ["business_id", "provider_message_id"] };

  it("stores the reply once and says the second is a repeat", async () => {
    const { client, tables } = uniqueClient(keys);
    const reply = { businessId: "b1", threadId: "t1", body: "Running late", providerMessageId: "id:<1@x>" };
    const first = await postInboundMessageOnce(reply, client);
    const second = await postInboundMessageOnce(reply, client);
    expect([first.duplicate, second.duplicate]).toEqual([false, true]);
    expect(second.message.id).toBe(first.message.id);
    expect(tables.messages).toHaveLength(1);
  });

  it("uses the thread the other delivery created at the same moment", async () => {
    const { client, tables, hideNext } = uniqueClient(keys);
    const first = await getOrCreateThread("b1", "job", "j1", undefined, client);
    hideNext();
    expect((await getOrCreateThread("b1", "job", "j1", undefined, client)).id).toBe(first.id);
    expect(tables.threads).toHaveLength(1);
  });

  it("recognises an email by its Message-ID, or by sender, text and day", () => {
    const now = new Date("2026-12-25T06:00:00Z");
    const email = { from: "a@example.com", subject: null, text: "Yes" };
    expect(inboundEmailKey({ ...email, messageId: " <1@x> " }, now)).toBe("id:<1@x>");
    expect(inboundEmailKey(email, now)).toBe(inboundEmailKey({ ...email }, now));
    expect(inboundEmailKey(email, now)).not.toBe(inboundEmailKey({ ...email, text: "No" }, now));
    expect(inboundEmailKey(email, now)).not.toBe(inboundEmailKey(email, new Date("2026-12-26T06:00:00Z")));
  });
});
