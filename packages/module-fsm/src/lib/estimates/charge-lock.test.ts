import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase, usedOp, type FakeSupabase } from "@cofounderai/core/test-support/fake-supabase";

const state = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("../../db/server", () => ({ createClient: async () => state.client }));
vi.mock("@cofounderai/core/db/server", () => ({ createClient: async () => state.client }));
vi.mock("@cofounderai/core/licensing/queries", () => ({ requireModule: vi.fn() }));

import { addChargeLine, deleteChargeLine, reorderChargeLines, updateChargeLine } from "./mutations";

let client: FakeSupabase;
function setup(doc_type: string, status: string) {
  client = createFakeSupabase({
    query: (call) => {
      if (call.table === "documents") return { data: { doc_type, status, party_id: "p", discount_amount: 0, shipping_amount: 0 }, error: null };
      if (call.table === "document_lines" && !usedOp(call, "maybeSingle")) return { data: [], error: null };
      return { data: null, error: null };
    },
  });
  state.client = client;
}
const writes = () => client.queries().filter((q) => ["insert", "update", "delete"].some((op) => usedOp(q, op)));

const edits: [string, () => Promise<void>][] = [
  ["add", () => addChargeLine("b", "d", { adHoc: { name: "Extra", unitPrice: 1, taxRate: 18 }, quantity: 1, taxable: true })],
  ["change", () => updateChargeLine("b", "d", "l", { unitPrice: 1 })],
  ["remove", () => deleteChargeLine("b", "d", "l")],
  ["reorder", () => reorderChargeLines("d", ["l"])],
];

/** ARK-28 (F-8): the server refuses, whatever the page shows. */
describe("charges on an issued invoice", () => {
  beforeEach(() => vi.clearAllMocks());
  for (const status of ["issued", "sent", "viewed", "partially_paid", "paid", "voided"]) {
    it.each(edits)(`can't %s once it's ${status}`, async (_name, edit) => {
      setup("invoice", status);
      await expect(edit()).rejects.toThrow("has been issued");
      expect(writes()).toEqual([]);
    });
  }
  it.each([["invoice", "draft"], ["estimate", "sent"]])("stay editable on an %s that is %s", async (type, status) => {
    setup(type, status);
    await deleteChargeLine("b", "d", "l");
    expect(client.queries("document_lines").some((q) => usedOp(q, "delete"))).toBe(true);
  });
});
