import { expect, it, vi } from "vitest";
import { createFakeSupabase, eqFilters, writtenRow } from "@cofounderai/core/test-support/fake-supabase";

const state = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("../../db/server", () => ({ createClient: async () => state.client }));
vi.mock("@cofounderai/core/db/server", () => ({ createClient: async () => state.client }));
vi.mock("@cofounderai/core/licensing/queries", () => ({ requireModule: vi.fn() }));
vi.mock("@cofounderai/core/rbac/require-permission", () => ({ requirePermission: vi.fn() }));

import { updateJob } from "./mutations";

/** ARK-27 (F-5): the update named a column that doesn't exist, so every edit failed. */
it("saves a job's description and scope of work to their own columns", async () => {
  const client = createFakeSupabase();
  state.client = client;
  await updateJob("job", "biz", { description: "Leak", scopeOfWork: "Replace the valve" });
  const [query] = client.queries("jobs");
  expect(writtenRow(query!)).toEqual({ description: "Leak", scope_of_work: "Replace the valve" });
  expect(eqFilters(query!)).toEqual({ id: "job", business_id: "biz" });
});
