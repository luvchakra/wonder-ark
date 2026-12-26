#!/usr/bin/env node
/**
 * The release pipeline's side of a change request (docs/releases.md). Runs in an app's GitHub workflow,
 * needs nothing installed, and reports to the portal, which decides what happens next.
 *
 *   node scripts/release.mjs checks   <running|finished>   from a pull request; NEEDS is the jobs' results
 *   node scripts/release.mjs data                      from a pull request: may it be merged? Fails while a change that
 *                                                      can lose stored data has no yes in the portal
 *   node scripts/release.mjs may-migrate               first step of a workflow that applies migrations after a
 *                                                      merge: fails unless that check was green
 *   node scripts/release.mjs dropped                   the pull request was closed without merging
 *   node scripts/release.mjs open                      main has a new version; writes CHANGE_ID, or SKIP=true,
 *                                                      and TESTS_HOLD=true when its tests must pass first
 *   node scripts/release.mjs stage <stage> <outcome> [--suite "Name=report file"]… [--site URL] [--note text]
 *   node scripts/release.mjs beside                    what runs beside the version that just went live: writes
 *                                                      CHANGE_ID, RUN_TESTS and RUN_LIVE
 *   node scripts/release.mjs late <outcome> [--suite …]   the result of the tests that ran beside it
 *   node scripts/release.mjs gate                      may it go live? Opens the gate, or leaves it waiting
 *   node scripts/release.mjs await-live                waits until the live address shows this version
 *   node scripts/release.mjs abort                     the run died: say so instead of going quiet
 *   node scripts/release.mjs next                      writes APPROVED, the versions waiting to be let through
 *
 * Nothing private goes in: ticket numbers and test names only. This log is public.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const env = process.env;
const PORTAL = env.RELEASE_PORTAL || "https://wonderapps.biz/api/releases";
export const GATE = "Release gate";
const PREFIXES = "ark|creator|home|hub|id|wise|works";

/* ------------------------------------------------------------ reading a change (tested, no network) */

const found = (text, re) => [...text.matchAll(re)].map((m) => m[1].toLowerCase());
const unique = (l) => [...new Set(l)];

/** Tickets a text mentions, and the ones it says it fixes ("Fixes HUB-12, HUB-13"). */
export function ticketsIn(text) {
  const one = new RegExp(`\\b((?:${PREFIXES})-\\d{1,6})\\b`, "gi");
  const lists = [...text.matchAll(new RegExp(`\\b(?:fix(?:es|ed)?|close[sd]?|resolve[sd]?):?\\s+((?:(?:${PREFIXES})-\\d{1,6}(?:\\s*(?:,|and|&)\\s*)*)+)`, "gi"))].map((m) => m[1]);
  return { tickets: unique(found(text, one)), fixes: unique(lists.flatMap((l) => found(l, one))) };
}

/** The pull requests behind a list of commit titles, squashed or merged with a merge commit. */
export const pullsIn = (titles) => unique([...titles.matchAll(/\(#(\d+)\)$|^Merge pull request #(\d+) from /gm)].map((m) => Number(m[1] ?? m[2])));

/** Has hosting built this commit? Its status says so when it is done, or held until the release gate opens. */
export const isBuilt = (statuses) => statuses.some((s) => s.context.startsWith("Vercel") && ((s.state === "success" && /completed/i.test(s.description ?? "")) || (s.state === "pending" && /waiting for checks/i.test(s.description ?? ""))));

/** The steps under "Founder check:" in a pull request, up to the next blank line. They are shown on the change request; the release goes live without waiting. */
export function founderCheck(body) {
  const m = /^[ \t>#*]*founder check:?\**[ \t]*:?[ \t]*(.*(?:\r?\n(?!\s*\r?\n)(?!\s*$).+)*)/im.exec(body);
  const text = (m?.[1] ?? "").replace(/<!--[\s\S]*?-->/g, "").trim();
  return /^(none|no|n\/a|-)?\.?$/i.test(text) ? "" : text;
}

const BREAKING = [
  [/\bdrop\s+(table|column|schema|type|view)\b/i, "removes stored data or its structure"],
  [/\btruncate\b/i, "empties a table"],
  [/\bdelete\s+from\b/i, "deletes stored rows"],
  [/\brename\s+(to|column)\b/i, "renames stored data"],
  [/\balter\s+column\s+\S+\s+(set\s+data\s+)?type\b/i, "changes the type of stored data"],
  [/\bset\s+not\s+null\b/i, "makes stored data required"],
];
/** What a migration does to data already stored. Function bodies don't run when it is applied, so they don't count. */
export function dataChange(sql) {
  const plain = sql.replace(/--.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(\$\w*\$)[\s\S]*?\1/g, "''");
  return unique(BREAKING.filter(([re]) => re.test(plain)).map(([, what]) => what));
}

/** A test report as counts and the first failures. Reads Playwright's JSON and any JUnit file (node --test, Vitest, Jest). */
export function readSuite(name, text) {
  const clean = (s) => String(s ?? "").replace(/\u001b\[[0-9;]*m/g, "").replace(/\s+/g, " ").trim();
  const out = { name, passed: 0, failed: 0, flaky: 0, notRun: 0, seconds: 0, problems: [] };
  const problem = (title, error) => out.problems.length < 20 && out.problems.push({ title: clean(title).slice(0, 300), error: clean(error).slice(0, 600) });
  if (text.trimStart().startsWith("{")) {
    const report = JSON.parse(text);
    out.seconds = Math.round((report.stats?.duration ?? 0) / 1000);
    const walk = (suite, trail) => {
      for (const s of suite.suites ?? []) walk(s, [...trail, s.title].filter(Boolean));
      for (const spec of suite.specs ?? [])
        for (const t of spec.tests ?? []) {
          const cut = (t.results ?? []).some((r) => r.status === "interrupted");
          if (cut || t.status === "skipped" || !t.status) out.notRun++;
          else if (t.status === "expected") out.passed++;
          else if (t.status === "flaky") {
            out.flaky++;
            out.passed++;
          } else {
            out.failed++;
            problem([...trail, spec.title].join(", "), t.results?.at(-1)?.error?.message);
          }
        }
    };
    walk(report, []);
    return out;
  }
  const unescape = (s) => s.replace(/&(lt|gt|quot|apos|amp|#(\d+));/g, (_, k, n) => (n ? String.fromCodePoint(Number(n)) : { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" }[k]));
  const attr = (tag, k) => unescape(new RegExp(`\\s${k}="([^"]*)"`).exec(tag)?.[1] ?? "");
  for (const [, tag, body = ""] of text.matchAll(/<testcase\b((?:[^>"]|"[^"]*")*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
    out.seconds += Number(attr(tag, "time")) || 0;
    if (/<(failure|error)\b/.test(body)) {
      out.failed++;
      const f = /<(?:failure|error)\b((?:[^>"]|"[^"]*")*)/.exec(body)[1];
      problem(attr(tag, "name"), attr(f, "message"));
    } else if (/<skipped\b/.test(body)) out.notRun++;
    else out.passed++;
  }
  out.seconds = Math.round(out.seconds);
  return out;
}

/** GitHub's `needs` for a pull request, one line per job, as one suite. */
export function jobSuite(needs) {
  const l = Object.entries(needs).filter(([name, j]) => j.result !== "skipped" && !name.startsWith("report"));
  const bad = l.filter(([, j]) => j.result !== "success");
  return { name: "Checks", passed: l.length - bad.length, failed: bad.length, problems: bad.map(([name, j]) => ({ title: name, error: `The ${name} check ended as ${j.result}.` })) };
}

/**
 * Would hosting skip the build of this merge? Asks the app's own rule: `ignoreCommand` in vercel.json, which
 * ends with 0 to skip. Any doubt means a build, so a release that never starts is still noticed.
 */
export function skipsBuild(config, cwd = process.cwd()) {
  const command = JSON.parse(config).ignoreCommand;
  if (!command) return false;
  try {
    const before = execFileSync("git", ["rev-parse", "HEAD^"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    execFileSync("bash", ["-c", command], { cwd, stdio: "ignore", timeout: 60_000, env: { PATH: env.PATH, HOME: env.HOME, VERCEL: "1", VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main", VERCEL_GIT_PREVIOUS_SHA: before } });
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------ talking to GitHub and the portal */

const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));
const output = (k, v) => {
  console.log(`${k}=${v}`);
  if (env.GITHUB_ENV) appendFileSync(env.GITHUB_ENV, `${k}=${v}\n`);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${k}=${v}\n`);
};
const event = () => JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
const run = () => `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;

async function identity() {
  const res = await fetch(`${env.ACTIONS_ID_TOKEN_REQUEST_URL}&audience=${encodeURIComponent("https://wonderapps.biz/releases")}`, { headers: { Authorization: `Bearer ${env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` } });
  if (!res.ok) throw new Error(`GitHub gave no identity token (${res.status}). The job needs "id-token: write".`);
  return (await res.json()).value;
}

/** Tries for about two minutes, so a portal that is being replaced at that moment doesn't stop a release. */
async function portal(body) {
  for (let attempt = 1; ; attempt++) {
    let status = 0;
    let json = {};
    try {
      const res = await fetch(PORTAL, { method: "POST", headers: { Authorization: `Bearer ${await identity()}`, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
      status = res.status;
      json = await res.json().catch(() => ({}));
      if (res.ok) return json;
    } catch (e) {
      json = { error: e.message };
    }
    const again = status === 0 || status === 429 || status >= 500;
    if (!again || attempt === 5) throw new Error(`The portal answered ${status || "nothing"} to "${body.action}": ${json.error ?? ""}`);
    await wait(attempt * 10);
  }
}

async function github(path, body) {
  const res = await fetch(`${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json" },
    ...(body && { body: JSON.stringify(body) }),
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status} to ${path.split("?")[0]}`);
  return res.json().catch(() => ({})); // starting something again answers with nothing
}

/** The mark the hosting service waits for before a version may reach the live address. */
const gate = (sha, state, description) => github(`statuses/${sha}`, { state, context: GATE, description, target_url: run() });

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 << 20 }).trim();

/** What a range of commits does to stored data, and the reasons a person must see it first. The key names the file and its content, so an answer never covers a later edit. */
function dataOf(base, sha) {
  const dir = env.MIGRATIONS_DIR || "supabase/migrations";
  const files = git("diff", "--name-only", "--diff-filter=AM", base, sha, "--", dir).split("\n").filter((f) => f.endsWith(".sql"));
  const reasons = files.flatMap((f) => {
    const sql = git("show", `${sha}:${f}`);
    const what = dataChange(sql);
    const name = f.split("/").pop();
    return what.length ? [{ key: `data/${name.slice(0, 120)}-${createHash("sha256").update(sql).digest("hex").slice(0, 12)}`.replace(/[^\w./-]/g, "-"), text: `The database change ${name} ${what.join(", and ")}. A rollback can't undo that.` }] : [];
  });
  return { data: reasons.length ? "breaking" : files.length ? "additive" : "none", reasons };
}

function about(prs) {
  const all = prs.map((p) => `${p.title}\n${p.body ?? ""}`).join("\n\n");
  const checks = prs.map((p) => ({ n: p.number, text: founderCheck(p.body ?? "") })).filter((c) => c.text);
  return { ...ticketsIn(all), check: checks.map((c) => c.text).join("\n").slice(0, 4000), asked: checks.map((c) => ({ key: `pr-${c.n}`, text: "It was marked for you to look at." })) };
}

/** A stage's outcome and its test reports, from the command line. A report that is missing counts as a failure. */
export function resultOf(outcome, flags) {
  const suites = [];
  const extra = {};
  for (let i = 0; i < flags.length; i += 2) {
    const v = flags[i + 1];
    if (flags[i] === "--suite") {
      const [name, file] = [v.slice(0, v.indexOf("=")), v.slice(v.indexOf("=") + 1)];
      if (existsSync(file)) suites.push(readSuite(name, readFileSync(file, "utf8")));
      else if (outcome !== "running") suites.push({ name, passed: 0, failed: 1, problems: [{ title: `${name} left no report`, error: "The tests stopped before they could write their results." }] });
    } else if (flags[i] === "--site" && v) extra.site = v;
    else if (flags[i] === "--note" && v) extra.note = v;
  }
  const broken = suites.some((s) => s.failed);
  const status = outcome === "running" ? "running" : outcome === "success" && !broken ? "passed" : "failed";
  return { status, suites, ...extra };
}

/* ------------------------------------------------------------ the commands */

const commands = {
  async checks(phase) {
    const { pull_request: pr } = event();
    const { asked, ...facts } = about([pr]);
    const d = dataOf(git("merge-base", pr.base.sha, pr.head.sha), pr.head.sha);
    const suites = phase === "finished" ? [jobSuite(JSON.parse(env.NEEDS))] : [];
    const status = phase !== "finished" ? "running" : suites[0].failed ? "failed" : "passed";
    const { id } = await portal({ action: "checks", pr: pr.number, status, title: pr.title.slice(0, 300), sha: pr.head.sha, ...facts, data: d.data, reasons: [...asked, ...d.reasons], suites, run: run() });
    console.log(`CHG-${id}: checks ${status}`);
  },

  async data() {
    const { pull_request: pr } = event();
    const { tickets, fixes, check } = about([pr]);
    const d = dataOf(git("merge-base", pr.base.sha, pr.head.sha), pr.head.sha);
    if (!d.reasons.length) return console.log("Nothing here can lose stored data.");
    const { id, approved } = await portal({ action: "data", pr: pr.number, title: pr.title.slice(0, 300), sha: pr.head.sha, tickets, fixes, check, data: d.data, reasons: d.reasons });
    if (approved) return;
    for (const r of d.reasons) console.log(`- ${r.text}`);
    throw new Error(`This can lose stored data, so don't merge it or run it on a live database before the founder has approved it: ${new URL(`/dashboard/tickets/changes/${id}`, PORTAL)}. After a yes this check runs again by itself.`);
  },

  async "may-migrate"() {
    const sha = env.RELEASE_SHA || env.GITHUB_SHA;
    const prs = (await github(`commits/${sha}/pulls`)).filter((p) => p.merged_at);
    if (!prs.length) throw new Error("This commit came from no pull request, so nobody was asked. The migration doesn't run.");
    for (const p of prs) {
      const { check_runs: runs } = await github(`commits/${p.head.sha}/check-runs?check_name=${encodeURIComponent("Stored data")}&filter=latest`);
      if (!runs.length || runs.some((r) => r.conclusion !== "success")) throw new Error(`The "Stored data" check of #${p.number} isn't green, so the migration doesn't run. Once it is approved in the portal and green, run this again.`);
    }
    console.log("Nothing that can lose stored data is waiting for an answer.");
  },

  async dropped() {
    await portal({ action: "dropped", pr: event().pull_request.number });
  },

  async open() {
    const sha = env.RELEASE_SHA;
    const { sha: last } = await portal({ action: "base" });
    let base = `${sha}~1`;
    if (last && last !== sha)
      try {
        git("merge-base", "--is-ancestor", last, sha);
        base = last;
      } catch {
        console.log("The version that is live isn't part of this one's history, so only the last commit is described.");
      }
    const numbers = pullsIn(git("log", "--reverse", "--format=%s", `${base}..${sha}`)).slice(-60);
    const prs = [];
    for (const n of numbers) prs.push(await github(`pulls/${n}`));
    const { asked, ...facts } = about(prs);
    const d = dataOf(base, sha);
    const title = (prs.at(-1)?.title ?? git("log", "-1", "--format=%s", sha)) + (prs.length > 1 ? ` (and ${prs.length - 1} more)` : "");
    const site = env.LIVE_URL;
    const r = await portal({
      action: "open", title: title.slice(0, 300), sha, prs: prs.map((p) => ({ n: p.number, title: p.title.slice(0, 300) })), ...facts, data: d.data, reasons: [...asked, ...d.reasons], run: run(), settings: true,
      ...(env.BROWSER_TESTS_SHORT_SET === "true" && { shortSet: true }),
      ...(env.CANDIDATE_URL && { candidate: env.CANDIDATE_URL }), ...(site && { liveUrl: site }), ...(env.ROLLBACK_URL && { rollback: env.ROLLBACK_URL }),
    });
    output("CHANGE_ID", r.id);
    output("SKIP", !!r.skip);
    output("TESTS_HOLD", r.settings?.holds ?? true); // a portal that doesn't know the settings yet: they hold it, as before
    if (r.skip) await gate(sha, "success", `Tested before, as CHG-${r.id}`);
    else await gate(sha, "pending", `CHG-${r.id}: testing`);
  },

  /**
   * After a merge: did the release of this version start? The hosting service's signal normally starts it. When
   * that hasn't come, this says where the version was built, so the workflow can start the release itself.
   */
  async merged() {
    const sha = env.RELEASE_SHA;
    const start = (url) => {
      output("START_URL", url);
      output("START", true);
    };
    const prs = (await github(`commits/${sha}/pulls`)).map((p) => ({ n: p.number, title: p.title.slice(0, 300) }));
    if (skipsBuild(existsSync("vercel.json") ? readFileSync("vercel.json", "utf8") : "{}")) {
      await portal({ action: "merged", sha, prs, unbuilt: true });
      return console.log("Hosting builds nothing for this merge, so it has no release of its own.");
    }
    for (let s = 0; s < Number(env.WAIT_SECONDS || 720); s += 30) {
      const { started } = await portal({ action: "merged", sha, prs });
      if (started) return console.log(`Its release started within ${s} seconds.`);
      await wait(30);
    }
    for (const d of await github(`deployments?sha=${sha}&environment=${encodeURIComponent(env.PRODUCTION_ENVIRONMENT || "Production")}`)) {
      const [last] = await github(`deployments/${d.id}/statuses?per_page=1`);
      if (last?.environment_url) return start(last.environment_url);
    }
    // A version that is held has no deployment on GitHub until its gate opens, and a project can have deployments
    // switched off. The build then shows only as a status on the commit, without an address.
    const { statuses } = await github(`commits/${sha}/status`);
    if (isBuilt(statuses)) return start("");
    throw new Error("Its release didn't start, and the hosting service shows no build of it.");
  },

  async stage(stage, outcome, ...flags) {
    const result = resultOf(outcome, flags);
    const r = await portal({ action: "stage", id: Number(env.CHANGE_ID), stage, ...result, run: run() });
    console.log(`CHG-${env.CHANGE_ID}: ${stage} ${result.status}`);
    // The live check stops nothing: the version is live and stays live.
    if (r.overtaken) console.log("A newer version went live during this check, so its result doesn't count.");
    else if (result.status === "failed" && stage === "live") process.exitCode = 1;
    else if (result.status === "failed") {
      await gate(env.RELEASE_SHA, "failure", `CHG-${env.CHANGE_ID}: stopped`);
      process.exitCode = 1;
      output("REPORTED", true);
    }
    if (stage === "golive" && result.status === "passed" && r.release) output("RELEASE", `v${r.release}`);
    if (stage === "golive" && result.status === "passed") output("BESIDE", !!(r.beside?.live || r.beside?.tests));
  },

  async beside() {
    const r = await portal({ action: "beside", sha: env.RELEASE_SHA, run: run() });
    output("CHANGE_ID", r.id ?? "");
    output("RUN_TESTS", !!r.tests);
    output("RUN_LIVE", !!r.live);
  },

  async late(outcome, ...flags) {
    const result = resultOf(outcome, flags);
    await portal({ action: "late", id: Number(env.CHANGE_ID), ...result, run: run() });
    console.log(`CHG-${env.CHANGE_ID}: tests beside the release ${result.status}`);
    if (result.status === "failed") process.exitCode = 1;
  },

  async gate() {
    const { go, stopped } = await portal({ action: "gate", id: Number(env.CHANGE_ID) });
    await gate(env.RELEASE_SHA, go ? "success" : stopped ? "failure" : "pending", `CHG-${env.CHANGE_ID}: ${go ? "may go live" : stopped ? "kept off, the site was rolled back" : "waiting for an answer"}`);
    output("GO", go);
  },

  /** Opens the gate for an approved version, then waits for it at the live address. */
  async "await-live"(...flags) {
    const sha = env.RELEASE_SHA;
    if (flags.includes("--open")) await gate(sha, "success", `CHG-${env.CHANGE_ID}: approved`);
    let asked = false;
    for (let s = 0; s < 600; s += 10) {
      const res = await fetch(`${env.LIVE_URL}${env.VERSION_PATH || "/api/version"}`, { cache: "no-store", signal: AbortSignal.timeout(10_000) }).catch(() => null);
      const { version } = res?.ok ? await res.json().catch(() => ({})) : {};
      if (version && String(version).length >= 7 && sha.startsWith(version)) return console.log(`${env.LIVE_URL} shows ${version} after ${s} seconds`);
      if (s >= 90 && !asked) {
        asked = true; // after a rollback the hosting service waits to be told
        await portal({ action: "promote", id: Number(env.CHANGE_ID) }).catch((e) => console.log(e.message));
      }
      await wait(10);
    }
    throw new Error("The live address didn't switch to the new version within 10 minutes.");
  },

  async abort() {
    await portal({ action: "abort", id: Number(env.CHANGE_ID), run: run() });
    if (env.RELEASE_SHA) await gate(env.RELEASE_SHA, "failure", `CHG-${env.CHANGE_ID}: stopped`);
  },

  async next() {
    let { approved, busy, recheck = [] } = await portal({ action: "next" });
    // A pull request the founder has said yes to: its red check runs again, and the portal then takes it off this list.
    for (const n of recheck) {
      const { head } = await github(`pulls/${n}`);
      const { workflow_runs: runs } = await github(`actions/runs?head_sha=${head.sha}&event=pull_request&status=failure&per_page=20`);
      for (const r of runs) await github(`actions/runs/${r.id}/rerun-failed-jobs`, {}).catch((e) => console.log(`#${n}: ${e.message}`));
    }
    // The live version has just been switched and the portal is still writing that down.
    for (let i = 0; busy && !approved.length && i < 30; i++) {
      await wait(10);
      ({ approved, busy } = await portal({ action: "next" }));
    }
    output("APPROVED", JSON.stringify(approved));
  },
};

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [name, ...args] = process.argv.slice(2);
  if (!Object.hasOwn(commands, name)) {
    console.error(`Unknown command: ${name}`);
    process.exit(2);
  }
  commands[name](...args).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
