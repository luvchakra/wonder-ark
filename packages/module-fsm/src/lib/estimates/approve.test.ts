import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase, usedOp, writtenRow } from "@cofounderai/core/test-support/fake-supabase";

/** ARK-61: however many times an estimate is approved, it becomes one job. */
const s = vi.hoisted(() => ({ client: null as unknown, estimate: "sent", converted: null as string | null, jobs: [] as string[] }));
const publish = vi.hoisted(() => vi.fn());
vi.mock("../../db/server", () => ({ createClient: async () => s.client }));
vi.mock("@cofounderai/core/db/server", () => ({ createClient: async () => s.client }));
vi.mock("@cofounderai/core/licensing/queries", () => ({ requireModule: vi.fn() }));
vi.mock("@cofounderai/core/rbac/require-permission", () => ({ requirePermission: vi.fn() }));
vi.mock("@cofounderai/core/events/mutations", () => ({ publish }));

import { approveEstimateInternal } from "./mutations";

beforeEach(() => {
  publish.mockReset();
  s.estimate = "sent";
  s.converted = null;
  s.jobs = [];
  s.client = createFakeSupabase({
    query: (call) => {
      if (call.table === "jobs") {
        if (!usedOp(call, "insert")) return { data: null, count: 0, error: null };
        const { id } = writtenRow(call) as { id: string };
        if (s.jobs.includes(id)) return { data: null, error: { code: "23505" } };
        s.jobs.push(id);
        return { data: null, error: null };
      }
      if (call.table === "opportunities") {
        if (usedOp(call, "update")) s.converted = (writtenRow(call) as { converted_job_id: string }).converted_job_id;
        return { data: { id: "o", business_id: "b", party_id: "p", converted_job_id: s.converted }, error: null };
      }
      if (usedOp(call, "update")) {
        const first = s.estimate !== "approved";
        s.estimate = "approved";
        return { data: first ? [{ id: "e" }] : [], error: null };
      }
      return { data: { status: s.estimate }, error: null };
    },
    rpc: () => ({ data: "JOB/26-27/0001", error: null }),
  });
});

describe("approving an estimate", () => {
  it("makes one job when two people approve at the same moment, and announces it once", async () => {
    const [a, b] = await Promise.all([approveEstimateInternal("b", "o", "e"), approveEstimateInternal("b", "o", "e")]);
    expect(a.jobId).toBe(b.jobId);
    expect(s.jobs).toEqual([a.jobId]);
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("returns the job an opportunity already has, even if the estimate was never marked", async () => {
    s.converted = "existing-job";
    expect(await approveEstimateInternal("b", "o", "e")).toEqual({ jobId: "existing-job" });
    expect(s.jobs).toEqual([]);
  });
});
