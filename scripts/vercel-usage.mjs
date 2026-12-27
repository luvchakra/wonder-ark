#!/usr/bin/env node
/**
 * How many server calls each project of the Vercel account made per day
 * (docs/ops/vercel-build-slots.md §7).
 *
 *   node scripts/vercel-usage.mjs [days]     default 14, at most 14
 *
 * Fails when a day went over LIMIT. Needs VERCEL_TOKEN, except in a cloud session of this project,
 * where the network adds the credential. The free plan's exact CPU figure is only on Vercel's
 * Usage page; calls are what drives it.
 */
import { pathToFileURL } from "node:url";

const TEAM = "team_PwlUHuFn41xbcHeTQHmD2j5l";
export const LIMIT = 3000;

/** One line per day, busiest project first. Vercel gives each project only its share of the total. */
export function summarize(data) {
  return data.map((day) => ({
    date: day.date.slice(0, 10),
    calls: day.function_invocation_successful_count + day.function_invocation_error_count + day.function_invocation_timeout_count,
    projects: (day.breakdown?.function_invocations ?? []).map((p) => `${p.name || "other"} ${p.percent}%`),
  }));
}

async function main(days = 14) {
  const to = new Date();
  const from = new Date(to.getTime() - (Math.min(Number(days) || 14, 14) - 1) * 86_400_000);
  from.setUTCHours(0, 0, 0, 0);
  const query = new URLSearchParams({ teamId: TEAM, type: "requests", from: from.toISOString(), to: to.toISOString() });
  const { VERCEL_TOKEN } = process.env;
  const res = await fetch(`https://api.vercel.com/v2/usage?${query}`, { headers: VERCEL_TOKEN ? { Authorization: `Bearer ${VERCEL_TOKEN}` } : {} });
  if (!res.ok) throw new Error(`Vercel answered ${res.status}. Set VERCEL_TOKEN.`);
  const rows = summarize((await res.json()).data);
  for (const { date, calls, projects } of rows) console.log(`${date}  ${String(calls).padStart(6)} calls  ${projects.join(", ")}${calls > LIMIT ? "  OVER" : ""}`);
  if (rows.some((r) => r.calls > LIMIT)) {
    console.log(`A day went over ${LIMIT} calls. Find out what ran then before running more.`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
