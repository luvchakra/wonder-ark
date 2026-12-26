import { expect, it, vi } from "vitest";
import { createFakeSupabase, type RecordedQuery } from "@cofounderai/core/test-support/fake-supabase";

const s = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("../../db/server", () => ({ createClient: async () => s.client }));
vi.mock("@cofounderai/core/db/server", () => ({ createClient: async () => s.client }));
vi.mock("@cofounderai/core/businesses/time-zone", () => ({ getBusinessTimeZone: async () => "Asia/Kolkata" }));
vi.mock("../gst/queries", () => ({ getBusinessGstProfile: async () => null }));

import { getDashboardSummary } from "./queries";

it("ARK-66: GST on purchases this month leaves out orders that are drafts or called off", async () => {
  const orders = [
    { id: "1", status: "received", cgst_amount: 9, sgst_amount: 9, igst_amount: 0, supplier_id: "s" },
    { id: "2", status: "draft", cgst_amount: 100, sgst_amount: 100, igst_amount: 0, supplier_id: "s" },
    { id: "3", status: "cancelled", cgst_amount: 100, sgst_amount: 100, igst_amount: 0, supplier_id: "s" },
  ];
  s.client = createFakeSupabase({
    query: (call: RecordedQuery) => {
      if (call.table !== "purchase_orders") return { data: [], error: null };
      const leftOut = call.ops.find((op) => op.method === "not" && op.args[0] === "status")?.args[2] as string | undefined;
      return { data: orders.filter((o) => !leftOut?.slice(1, -1).split(",").includes(o.status)), error: null };
    },
  });
  expect((await getDashboardSummary("b", true)).gstPayableThisMonth).toBe(18);
});
