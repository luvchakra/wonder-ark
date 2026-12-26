/**
 * Reads that must see every row. PostgREST answers with at most `max-rows` rows (1,000) and
 * no error, so a total added up from a plain `.select()` is quietly short for a busy
 * business. Any query whose rows are summed, filed or looked up in goes through here.
 * Both keep the `{ data, error }` shape of the query they wrap; on an error `data` is empty.
 */
const PAGE = 1000;
/** `.in()` filters travel in the URL; many more ids than this make it too long to accept. */
const ID_BATCH = 100;
const PARALLEL = 8;
/** Far beyond any real ledger. Reaching it is an error, never a short answer. */
const MAX_ROWS = 500_000;

/* The database types are untyped here (Database = any), as in every other query. */
/* eslint-disable @typescript-eslint/no-explicit-any */
type Rows = { data: any[]; error: any };

/** Every row of a query. `query` builds it afresh for each page. `key`, a unique column, is
 * added as the last sort so pages never overlap or skip; only a table without `id` names one. */
export async function allRows(query: () => any, key = "id"): Promise<Rows> {
  const rows: any[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await query().order(key).range(from, from + PAGE - 1);
    if (error) return { data: [], error };
    for (const row of data ?? []) rows.push(row);
    if ((data ?? []).length < PAGE) return { data: rows, error: null };
  }
  return { data: [], error: new Error("Too many records to read at once. Choose a shorter period.") };
}

/** Every row matching a list of ids, however long the list. Rows come back grouped by batch
 * of ids, so a caller that needs an order sorts them. */
export async function allRowsIn(ids: Iterable<string | null | undefined>, query: (batch: string[]) => any, key = "id"): Promise<Rows> {
  const unique = [...new Set(ids)].filter((id): id is string => Boolean(id));
  const batches: string[][] = [];
  for (let i = 0; i < unique.length; i += ID_BATCH) batches.push(unique.slice(i, i + ID_BATCH));
  const rows: any[] = [];
  for (let i = 0; i < batches.length; i += PARALLEL) {
    for (const result of await Promise.all(batches.slice(i, i + PARALLEL).map((batch) => allRows(() => query(batch), key)))) {
      if (result.error) return result;
      for (const row of result.data) rows.push(row);
    }
  }
  return { data: rows, error: null };
}
