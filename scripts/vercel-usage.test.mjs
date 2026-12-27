import { test } from "node:test";
import assert from "node:assert/strict";
import { summarize } from "./vercel-usage.mjs";

test("counts failed calls too, and names each project's share", () => {
  const day = {
    date: "2026-12-24T00:00:00.000Z",
    function_invocation_successful_count: 10,
    function_invocation_error_count: 2,
    function_invocation_timeout_count: 1,
    breakdown: { function_invocations: [{ name: "wonderark", percent: 90 }, { name: "", percent: 10 }] },
  };
  assert.deepEqual(summarize([day, { ...day, breakdown: undefined }]), [
    { date: "2026-12-24", calls: 13, projects: ["wonderark 90%", "other 10%"] },
    { date: "2026-12-24", calls: 13, projects: [] },
  ]);
});
