import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

/** An emailed reply arrives with no signed-in user, so everything it writes has to go through
 * the client the webhook hands over; the session client has no rights then. */
const { createClient } = vi.hoisted(() => ({ createClient: vi.fn(() => Promise.reject(new Error("no session"))) }));
vi.mock("../db/server", () => ({ createClient }));

import { getOrCreateThread, postMessage } from "./mutations";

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
