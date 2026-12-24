#!/usr/bin/env node
/**
 * PLATFORM-P1-15.1: writes packages/core/src/admin/schema-manifest.json, the structure a
 * database has once every migration is applied. The live app compares its own database with
 * it once a day (platform-schema-check.ts) and alerts when they differ.
 *
 *   npm run build:schema-manifest            after adding a migration (needs local Postgres)
 *   node scripts/build-schema-manifest.mjs --check <database-url>
 *                                            compare a migrated database with the file; the
 *                                            nightly run does this on a real Supabase stack
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withTestDatabase } from "./lib/rls-test-harness.mjs";

const ROOT = new URL("..", import.meta.url).pathname;
export const MANIFEST = join(ROOT, "packages/core/src/admin/schema-manifest.json");
export const SNAPSHOT_SQL = "select platform.schema_snapshot()";

export function readManifest() {
  return JSON.parse(readFileSync(MANIFEST, "utf8"));
}

export function differences(expected, actual) {
  return [...new Set([...Object.keys(expected), ...Object.keys(actual)])].filter((name) => expected[name] !== actual[name]).sort();
}

/** Runs `testFn` against a throwaway database with every migration applied. */
export function withMigratedDatabase(testFn) {
  return withTestDatabase({
    dbNamePrefix: "schema_manifest",
    migrationsDir: join(ROOT, "supabase", "migrations"),
    stubFile: join(ROOT, "supabase", "tests", "local-stub.sql"),
    testFn,
  });
}

async function main() {
  if (process.argv[2] === "--check") {
    const out = execFileSync("psql", [process.argv[3], "-v", "ON_ERROR_STOP=1", "-tAc", SNAPSHOT_SQL], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    const diff = differences(readManifest(), JSON.parse(out));
    if (diff.length > 0) {
      console.error(`${diff.length} difference(s) from schema-manifest.json:\n${diff.join("\n")}`);
      process.exit(1);
    }
    console.log("The database matches schema-manifest.json.");
    return;
  }
  await withMigratedDatabase(async ({ psql }) => {
    const snapshot = JSON.parse(psql(SNAPSHOT_SQL));
    const sorted = Object.fromEntries(Object.entries(snapshot).sort(([a], [b]) => (a < b ? -1 : 1)));
    writeFileSync(MANIFEST, `${JSON.stringify(sorted, null, 0).replaceAll('","', '",\n"')}\n`);
    console.log(`Wrote ${Object.keys(sorted).length} objects to ${MANIFEST}`);
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
