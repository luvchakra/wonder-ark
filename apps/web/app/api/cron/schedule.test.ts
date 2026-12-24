import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

/** ARK-04: a job nobody schedules never runs, however well it works. */
it("every job under /api/cron is scheduled once", () => {
  const jobs = readdirSync(new URL(".", import.meta.url), { withFileTypes: true }).filter((entry) => entry.isDirectory());
  const { crons } = JSON.parse(readFileSync(new URL("../../../vercel.json", import.meta.url), "utf8")) as { crons: { path: string }[] };
  expect(crons.map((cron) => cron.path).sort()).toEqual(jobs.map((job) => `/api/cron/${job.name}`).sort());
});
