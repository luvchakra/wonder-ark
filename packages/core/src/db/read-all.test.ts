import { describe, expect, it } from "vitest";
import { createFakeSupabase, type RecordedQuery } from "../test-support/fake-supabase";
import { allRows, allRowsIn } from "./read-all";

/** ARK-57, FIN-4: a total must count every record, not PostgREST's first 1,000. The fake below cuts
 * every answer at 1,000 rows, as the live database does. */
const rows = Array.from({ length: 2503 }, (_, i) => ({ id: `id-${String(i).padStart(4, "0")}`, amount: 1 }));
const arg = (call: RecordedQuery, method: string) => call.ops.find((op) => op.method === method)?.args;

function client(table: typeof rows) {
  return createFakeSupabase({
    query: (call) => {
      const wanted = arg(call, "in")?.[1] as string[] | undefined;
      const [from, to] = (arg(call, "range") ?? [0, 999]) as [number, number];
      return { data: table.filter((r) => !wanted || wanted.includes(r.id)).slice(from, Math.min(to + 1, from + 1000)), error: null };
    },
  });
}

describe("allRows", () => {
  it("adds up every row past the 1,000 cut, each once", async () => {
    const db = client(rows);
    const { data, error } = await allRows(() => db.from("documents").select!("id, amount"));
    expect(error).toBeNull();
    expect(data.reduce((sum, r) => sum + r.amount, 0)).toBe(2503);
    expect(new Set(data.map((r) => r.id)).size).toBe(2503);
  });

  it("sorts by a unique column so pages can't overlap", async () => {
    const db = client(rows.slice(0, 3));
    await allRows(() => db.from("tax_identities").select!("*"), "party_id");
    expect(arg(db.queries()[0]!, "order")).toEqual(["party_id"]);
  });

  it("gives back an error, and no partial rows, when a later page fails", async () => {
    let page = 0;
    const db = createFakeSupabase({ query: () => (page++ === 0 ? { data: rows.slice(0, 1000), error: null } : { data: null, error: new Error("boom") }) });
    const result = await allRows(() => db.from("documents").select!("*"));
    expect(result.data).toEqual([]);
    expect(result.error).toBeInstanceOf(Error);
  });
});

describe("allRowsIn", () => {
  it("finds every id in a long list, asking for each once and in short requests", async () => {
    const db = client(rows);
    const ids = rows.map((r) => r.id);
    const { data } = await allRowsIn([...ids, ids[0], null, undefined], (batch) => db.from("documents").in!("id", batch));
    expect(data).toHaveLength(2503);
    expect(Math.max(...db.queries().filter((c) => arg(c, "in")).map((c) => (arg(c, "in")![1] as string[]).length))).toBeLessThanOrEqual(100);
  });

  it("asks nothing for an empty list", async () => {
    const db = client(rows);
    expect(await allRowsIn([], (batch) => db.from("documents").in!("id", batch))).toEqual({ data: [], error: null });
    expect(db.calls).toHaveLength(0);
  });
});
