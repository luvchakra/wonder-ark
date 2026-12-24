import { describe, expect, it } from "vitest";
import type { createAdminClient } from "../db/admin";
import { createFakeSupabase, type QueryResult } from "../test-support/fake-supabase";
import manifest from "./schema-manifest.json";
import { checkSchema, compareSchema } from "./platform-schema-check";

const answering = (result: QueryResult) => createFakeSupabase({ rpc: () => result }) as unknown as ReturnType<typeof createAdminClient>;

describe("compareSchema (PLATFORM-P1-15.1)", () => {
  const code = { "function core.write_audit_log(uuid)": "new", "table core.payments": "a", 'policy "p" on core.payments': "b" };

  it("finds nothing when the database matches", () => {
    expect(compareSchema(code, { ...code })).toEqual([]);
  });

  it("names what is missing and what differs, such as a security fix that was never applied", () => {
    expect(compareSchema(code, { "function core.write_audit_log(uuid)": "old", "table core.payments": "a" })).toEqual([
      "function core.write_audit_log(uuid): different",
      'policy "p" on core.payments: missing',
    ]);
  });

  it("reports a policy the code no longer has, but not a leftover index", () => {
    const live = { ...code, 'policy "old" on core.payments': "x", "index extra on core.payments": "y" };
    expect(compareSchema(code, live)).toEqual(['policy "old" on core.payments: not in the code']);
  });
});

describe("checkSchema", () => {
  it("passes on a database built from the code", async () => {
    await expect(checkSchema(answering({ data: manifest, error: null }))).resolves.toEqual({ problems: [], error: null });
  });

  it("treats a database without the check as behind the code", async () => {
    const result = await checkSchema(answering({ data: null, error: { code: "PGRST202", message: "not found" } }));
    expect(result).toEqual({ problems: ["function platform.schema_snapshot(): missing"], error: null });
  });

  it("says it couldn't check, rather than that all is well", async () => {
    await expect(checkSchema(answering({ data: null, error: { code: "57014", message: "timeout" } }))).resolves.toEqual({ problems: [], error: "timeout" });
    expect((await checkSchema(answering({ data: null, error: null }))).error).toBeTruthy();
  });
});
