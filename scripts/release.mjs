#!/usr/bin/env node
/**
 * The release pipeline's side of a change request (docs/releases.md). Runs in an app's GitHub workflow,
 * needs nothing installed, and reports to the portal, which decides what happens next.
 *
 *   node scripts/release.mjs checks   <running|finished>   from a pull request; NEEDS is the jobs' results
 *   node scripts/release.mjs data                      from a pull request: may it be merged? Fails while a change that
 *                                                      can lose stored data has no yes in the portal
 *   node scripts/release.mjs merge                     from a pull request: waits for the jobs named in JOBS, reports
 *                                                      them, and merges and starts the release when all are green
 *   node scripts/release.mjs may-migrate [file]…       first step of a workflow that applies migrations after a
 *                                                      merge: fails unless that check was green for the merge
 *                                                      that brought each waiting file (needs the full history)
 *   node scripts/release.mjs dropped                   the pull request was closed without merging
 *   node scripts/release.mjs open                      main has a new version; writes CHANGE_ID, or SKIP=true,
 *                                                      and TESTS_HOLD=true when its tests must pass first
 *   node scripts/release.mjs merged                    a merge whose release hasn't started: tells the portal, and
 *                                                      starts it, after a while when its tests come first
 *   node scripts/release.mjs built                     hosting has built a version (or couldn't): starts its release
 *                                                      if the merge didn't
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
import { dirname } from "node:path";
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

/**
 * How far hosting is with this commit, from its statuses: "built" when it is done or held until the release gate
 * opens, "failed", "canceled" (a newer commit took its place) or "building". A repository that feeds several
 * Vercel projects names the right status in VERCEL_STATUS.
 */
export function buildState(statuses, name = "") {
  const mine = statuses.filter((s) => (name ? s.context === name : s.context.startsWith("Vercel")));
  const is = (state, re) => mine.some((s) => state.includes(s.state) && re.test(s.description ?? ""));
  if (is(["success"], /completed/i) || is(["pending"], /waiting for checks/i)) return "built";
  if (is(["success", "failure", "error"], /cancell?ed/i)) return "canceled";
  return is(["failure", "error"], /(?:)/) ? "failed" : "building";
}

/** The steps under "Founder check:" in a pull request, up to the next blank line. They are shown on the change request; the release goes live without waiting. */
export function founderCheck(body) {
  const m = /^[ \t>#*]*founder check:?\**[ \t]*:?[ \t]*(.*(?:\r?\n(?!\s*\r?\n)(?!\s*$).+)*)/im.exec(body);
  const text = (m?.[1] ?? "").replace(/<!--[\s\S]*?-->/g, "").trim();
  return /^(none|no|n\/a|-)?\.?$/i.test(text) ? "" : text;
}

const NAME = String.raw`(?:"[^"]*"|[\w%]+)(?:\.(?:"[^"]*"|[\w%]+))*`;
/** One step of an "alter table", at its start or after a comma. The word "column" may be left out everywhere. */
const step = (what) => new RegExp(String.raw`^alter\s+(?:foreign\s+)?table\s+(?:[\s\S]*,|(?:if\s+exists\s+)?(?:only\s+)?${NAME}\s*\*?)\s*\b${what}`, "i");
const BREAKING = [
  [/\bdrop\s+(table|column|attribute|schema|type|domain|view|materialized\s+view|foreign\s+table|sequence|extension|owned|database)\b/i, "removes stored data or its structure"],
  [step(String.raw`drop\b(?!\s+constraint\b)`), "removes stored data or its structure"],
  [/\btruncate\b/i, "empties a table"],
  [/\bdelete\s+from\b|\bthen\s+delete\b/i, "deletes stored rows"],
  [/\brename\s+(to|column|attribute|value)\b/i, "renames stored data"],
  [step(String.raw`rename\b(?!\s+constraint\b)`), "renames stored data"],
  [/\balter\s+(column|attribute)\s+\S+\s+(set\s+data\s+)?type\b/i, "changes the type of stored data"],
  [step(String.raw`alter\s+${NAME}\s+(?:set\s+data\s+)?type\b`), "changes the type of stored data"],
  [/\bset\s+not\s+null\b/i, "makes stored data required"],
];
/**
 * What a migration does to data already stored. A function's body counts only when the same file runs it, and a DO
 * block's always does, with the SQL it writes as text. Rights ("revoke truncate") and the name of a function aren't
 * data. Filling a column or a table that the same file adds overwrites nothing. A function that is in the database
 * already can't be looked into from here: docs/releases.md says what to do then.
 */
export function dataChange(sql) {
  const quiet = /^(grant|revoke|comment|alter\s+default\s+privileges|(create(\s+or\s+replace)?|alter)\s+(function|procedure|trigger|policy|role|index|constraint)|drop\s+(function|procedure|trigger|policy|index))\b/i;
  const text = sql.replace(/--.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  const functions = [...text.matchAll(/\bcreate\s+(?:or\s+replace\s+)?(?:function|procedure)\s+(?:"?\w+"?\.)?"?(\w+)"?\s*\([\s\S]*?(\$\w*\$)([\s\S]*?)\2/gi)].map((m) => ({ name: m[1], body: m[3] }));
  const run = [];
  const plain = text
    .replace(/(\bdo\s+(?:language\s+\w+\s+)?)?(\$\w*\$)([\s\S]*?)\2/gi, (_, runs, _tag, body) => (runs ? (run.push(body), "") : "''"))
    .replace(/'(?:[^']|'')*'/g, "''");
  const statements = plain
    .split(";")
    // Inside a body a statement can follow "begin", "then", "else" or "loop".
    .map((s) => s.trim().replace(/^(?!merge|insert|with|create|select)[\s\S]*?\b(?:begin|then|else|loop)\s+(?=(?:alter|update|insert|drop|delete|merge|truncate)\b)/i, ""))
    .filter((s) => s && !quiet.test(s));
  const calls = statements.filter((s) => /^(?:begin\s+)?(select|perform|call|with|execute|insert|update|delete|merge|create\s+(?:table|materialized)\b[\s\S]*?\bas\s*\(?\s*(?:select|with))\b/i.test(s));
  // Quoted text in a body is a call only when it reads like a statement: 'select f()' is, the name 'f(int)' isn't.
  const quoted = /'((?:[^']|'')*)'/g;
  // When a body joins text onto a statement ('select ' || name, format('select %s', name)), any name in it may be the call.
  const joined = /(?:'|\$\w*\$)\s*(?:select|perform|call|with|do|insert|update)\b[^']*(?:'\s*\|\||%)/i;
  const called = (body) => joined.test(body) ? body : body.replace(quoted, (_, text) => (/^\s*(select|perform|call|with|do|insert|update)\b/i.test(text) ? ` ${text} ` : "''"));
  const runs = (f) => !run.includes(f.body) && new RegExp(String.raw`\b${f.name}"?\s*\(`, "i").test([...calls, ...run.map(called)].join("\n"));
  for (let f; (f = functions.find(runs)); ) run.push(f.body); // one function can call the next
  // SQL written as text: execute 'drop table a', or execute format('…').
  const written = run.filter((b) => /\bexecute\b/i.test(b)).flatMap((b) => [...b.matchAll(/'((?:[^']|'')*)'|(\$\w*\$)([\s\S]*?)\2/g)].map((m) => (m[1] ?? m[3]).replace(/''/g, "'")));

  const names = (re) => new Set([...plain.matchAll(re)].map((m) => m[1].toLowerCase()));
  const added = names(/\badd\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?"?(?!(?:constraint|primary|unique|check|foreign|exclude|column|if)\b)(\w+)/gi);
  const created = names(/\bcreate\s+table\s+([\w."]+)/gi); // not "if not exists": that table may be there already, with rows
  /** Does "set a = 1, b = 2 from …" touch a column that had values before this file? */
  const old = (set) => {
    let depth = 0;
    const flat = [...set].map((c) => ((depth += c === "(" ? 1 : c === ")" ? -1 : 0), depth ? " " : c)).join("");
    const columns = flat.split(/\b(?:from|where|returning|when)\b/i)[0].split(",").map((x) => /^\s*"?(\w+)"?\s*=/.exec(x)?.[1].toLowerCase());
    return !columns.every((c) => c && added.has(c));
  };
  const overwrites = statements.some((s) => {
    const update = /^(?:begin\s+|with\b[\s\S]*?\)\s*)?update\s+(?:only\s+)?([\w."]+)(?:\s+(?:as\s+)?(?!set\b)\w+)?\s+set\s+([\s\S]*)/i.exec(s);
    // Adding rows and overwriting the ones that are there already.
    const upsert = /\binsert\s+into\s+([\w."]+)[\s\S]*?\bon\s+conflict\b[\s\S]*?\bdo\s+update\s+set\s+([\s\S]*)/i.exec(s);
    const merge = /\bmerge\s+into\s+(?:only\s+)?([\w."]+)[\s\S]*?\bthen\s+update\s+set\s+([\s\S]*)/i.exec(s);
    return [update, upsert, merge].some((m) => m && !created.has(m[1].toLowerCase()) && old(m[2]));
  });
  return unique([...BREAKING.filter(([re]) => statements.some((s) => re.test(s))).map(([, what]) => what), ...(overwrites ? ["overwrites stored values"] : []), ...[...run, ...written].flatMap(dataChange)]);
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
  const l = Object.entries(needs).filter(([name, j]) => j.result !== "skipped" && !name.startsWith("report") && name !== "stored-data");
  const bad = l.filter(([, j]) => j.result !== "success");
  return { name: "Checks", passed: l.length - bad.length, failed: bad.length, problems: bad.map(([name, j]) => ({ title: name, error: `The ${name} check ended as ${j.result}.` })) };
}

/** Why a pull request isn't merged by itself, or nothing when it may be. Only the owner's own, from this repository, all green. */
export function mayMerge(pr, needs, data, nightly, repository) {
  if (pr.draft || pr.state !== "open" || pr.base.ref !== "main") return "it is a draft, closed, or not for main.";
  if (pr.head.repo?.full_name !== repository || pr.user.login !== repository.split("/")[0]) return "only the owner's own pull requests from this repository are.";
  const bad = Object.entries(needs).filter(([, j]) => j.result !== "success").map(([n]) => n);
  if (bad.length || !Object.keys(needs).length) return `not green: ${bad.join(", ") || "nothing was checked"}.`;
  if (data !== "none") return "it changes the database. Merge it by hand once that change is where it has to be.";
  return nightly === "failure" ? "the last nightly run failed. Fix that first." : "";
}

/**
 * Would hosting skip the build of this merge? Asks the app's own rule: `ignoreCommand` in vercel.json, which
 * ends with 0 to skip. `built` is the version hosting built last, which is what its rule compares with; without it,
 * the commit before. Any doubt means a build, so a release that never starts is still noticed.
 */
export function skipsBuild(config, cwd = process.cwd(), built = "") {
  const command = JSON.parse(config).ignoreCommand;
  if (!command) return false;
  try {
    const [now, before] = execFileSync("git", ["rev-parse", "HEAD", "HEAD^"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split("\n");
    execFileSync("bash", ["-c", command], { cwd, stdio: "ignore", timeout: 60_000, env: { PATH: env.PATH, HOME: env.HOME, VERCEL: "1", VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main", VERCEL_GIT_COMMIT_SHA: now, VERCEL_GIT_PREVIOUS_SHA: built || before, RELEASE_CHECK: "1" } });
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
/** The app's own "skip this build" rule, for a project whose vercel.json may be in a folder of the repository. */
const unbuilt = (built) => {
  const config = env.VERCEL_CONFIG || "vercel.json";
  return existsSync(config) && skipsBuild(readFileSync(config, "utf8"), dirname(config), built);
};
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

async function github(path, body, method = body ? "POST" : "GET") {
  const res = await fetch(`${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/${path}`, {
    method,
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
  async checks(phase, needs = env.NEEDS) {
    const { pull_request: pr } = event();
    const { asked, ...facts } = about([pr]);
    const d = dataOf(git("merge-base", pr.base.sha, pr.head.sha), pr.head.sha);
    const suites = phase === "finished" ? [jobSuite(typeof needs === "string" ? JSON.parse(needs) : needs)] : [];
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

  /**
   * Runs beside the checks and waits for them, because a job that starts after them would wait for a machine again.
   * It installs nothing: it is the only job of a pull request whose token can write.
   */
  async merge() {
    const { pull_request: pr } = event();
    const names = env.JOBS.split(",").map((n) => n.trim());
    const report = (...args) => commands.checks(...args).catch((e) => console.log(e.message)); // never holds a merge
    await report("running");
    let jobs = [];
    const ended = () => names.every((n) => jobs.some((j) => j.name === n && j.status === "completed"));
    for (let s = 0; s < Number(env.WAIT_SECONDS || 1500) && !ended(); s += 3) {
      if (s) await wait(3);
      ({ jobs } = await github(`actions/runs/${env.GITHUB_RUN_ID}/jobs?filter=latest&per_page=100`).catch(() => ({ jobs })));
    }
    // A job that is missing or never ended counts as failed.
    const needs = Object.fromEntries(names.map((n) => [n, { result: jobs.find((j) => j.name === n)?.conclusion ?? "missing" }]));
    await report("finished", Object.fromEntries(Object.entries(needs).map(([n, j]) => [n === "Stored data" ? "stored-data" : n, j])));

    const now = await github(`pulls/${pr.number}`);
    const { workflow_runs: nightly } = env.NIGHTLY ? await github(`actions/workflows/${env.NIGHTLY}/runs?event=schedule&status=completed&per_page=1`) : { workflow_runs: [] };
    const why = mayMerge(now, needs, dataOf(git("merge-base", pr.base.sha, pr.head.sha), pr.head.sha).data, nightly[0]?.conclusion, env.GITHUB_REPOSITORY);
    if (why) return console.log(`::notice::Not merged by itself: ${why}`);
    const merged = await github(`pulls/${pr.number}/merge`, { sha: pr.head.sha, merge_method: env.MERGE_METHOD || "squash", ...(env.MERGE_METHOD !== "merge" && { commit_title: `${now.title} (#${pr.number})` }) }, "PUT").catch((e) => console.log(`::notice::Not merged by itself, a conflict with main or a newer commit is likely: ${e.message}`));
    if (!merged) return;
    console.log(`Merged as ${merged.sha}`);
    // Merged with the workflow's own token, GitHub starts no other workflow for it.
    await github("actions/workflows/release.yml/dispatches", { ref: "main", inputs: { sha: merged.sha, early: "true" } });
  },

  async "may-migrate"(...files) {
    // An earlier migration that was refused may still be waiting, so each file is asked about by the merge that brought it.
    const commits = files.length ? unique(files.map((f) => git("log", "-1", "--first-parent", "--format=%H", "--", f))) : [env.RELEASE_SHA || env.GITHUB_SHA];
    const prs = [];
    for (const sha of commits) {
      const found = sha ? (await github(`commits/${sha}/pulls`)).filter((p) => p.merged_at) : [];
      if (!found.length) throw new Error(`${sha || "A file"} came from no pull request, so nobody was asked. The migration doesn't run.`);
      prs.push(...found);
    }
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
    const { sha: last, built, holds } = await portal({ action: "base" });
    if (env.EARLY === "true") {
      // Started by the merge, while hosting is still building.
      const why = unbuilt(built) ? "Hosting builds nothing for this merge." : holds !== false ? "Its tests come first and need the built version, so its release starts when that is ready." : "";
      if (why) {
        console.log(why);
        // Beside this run, release-start.yml waits for a built signal that may not come.
        await github("actions/workflows/release-start.yml/dispatches", { ref: "main", inputs: { sha } });
        return output("SKIP", true);
      }
    }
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
   * Asked when a release didn't start at the merge. One whose tests come first is normally started by the hosting
   * service's signal. When that hasn't come, this says where the version was built, so the workflow can start it.
   */
  async merged() {
    const sha = env.RELEASE_SHA;
    const start = (url) => {
      output("START_URL", url);
      output("START", true);
    };
    const prs = (await github(`commits/${sha}/pulls`)).map((p) => ({ n: p.number, title: p.title.slice(0, 300) }));
    const { built } = await portal({ action: "base" });
    if (unbuilt(built)) {
      await portal({ action: "merged", sha, prs, unbuilt: true });
      return console.log("Hosting builds nothing for this merge, so it has no release of its own.");
    }
    for (let s = 0; s < Number(env.WAIT_SECONDS || 720); s += 30) {
      const { started, holds } = await portal({ action: "merged", sha, prs });
      if (started) return console.log(`Its release started within ${s} seconds.`);
      if (holds === false) return start(""); // it should have started at the merge
      await wait(30);
    }
    for (const d of await github(`deployments?sha=${sha}&environment=${encodeURIComponent(env.PRODUCTION_ENVIRONMENT || "Production")}`)) {
      const [last] = await github(`deployments/${d.id}/statuses?per_page=1`);
      if (last?.environment_url) return start(last.environment_url);
    }
    // A version that is held has no deployment on GitHub until its gate opens, and a project can have deployments
    // switched off. The build then shows only as a status on the commit, without an address.
    const { statuses } = await github(`commits/${sha}/status`);
    if (buildState(statuses, env.VERCEL_STATUS) === "built") return start("");
    throw new Error("Its release didn't start, and the hosting service shows no build of it.");
  },

  /**
   * Hosting has built a version, or couldn't. Its release normally started at the merge and is waiting for this.
   * When tests come first it starts here, because they need the address; when it hasn't started, this is the second way.
   */
  async built() {
    for (let s = 0; s < Number(env.WAIT_SECONDS || 180); s += 10) {
      const { started, approved, holds } = await portal({ action: "merged", sha: env.RELEASE_SHA, prs: [] });
      if (started) return console.log("Its release has started already.");
      if (approved || holds !== false) break; // built again after a yes, or its tests come first
      await wait(10);
    }
    output("START_URL", env.CANDIDATE_URL ?? "");
    output("START", true);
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

  /**
   * Waits for the version at the live address; with --open it opens the gate of an approved one first. The gate
   * can be open before hosting has finished building, so this also watches the build.
   */
  async "await-live"(...flags) {
    const sha = env.RELEASE_SHA;
    const id = Number(env.CHANGE_ID);
    if (flags.includes("--open")) await gate(sha, "success", `CHG-${id}: approved`);
    const began = Date.now();
    const seconds = () => Math.round((Date.now() - began) / 1000);
    let nudge = 0; // when hosting is told again, in seconds
    let end = Number(env.WAIT_SECONDS || 1500);
    for (let turn = 0; seconds() < end; turn++) {
      const build = await github(`commits/${sha}/status`).then((r) => buildState(r.statuses, env.VERCEL_STATUS)).catch(() => "building");
      // The live site is asked once the build is done. Before that only now and then, for a build that shows no status.
      const res = build !== "built" && turn % 6 !== 5 ? null : await fetch(`${env.LIVE_URL}${env.VERSION_PATH || "/api/version"}`, { cache: "no-store", signal: AbortSignal.timeout(10_000) }).catch(() => null);
      const { version } = res?.ok ? await res.json().catch(() => ({})) : {};
      if (version && String(version).length >= 7 && sha.startsWith(version)) return console.log(`${env.LIVE_URL} shows ${version} after ${seconds()} seconds`);
      if (build === "failed") {
        await commands.stage("candidate", "failure", "--note", "Vercel couldn't build this version.");
        return;
      }
      if (build === "canceled") {
        console.log("Hosting dropped this build for a newer one, which carries its changes.");
        return output("GO", false);
      }
      if (build === "built" && !nudge) {
        nudge = seconds() + 15;
        end = Math.min(end, seconds() + 600); // a version that is ready goes live in seconds
      } else if (build === "built" && seconds() >= nudge) {
        // Built, and still not live: hosting missed the open gate, or it waits to be told, as after a rollback.
        nudge = seconds() + 60;
        const { stopped } = await portal({ action: "promote", id }).catch((e) => console.log(e.message)) ?? {};
        if (stopped) {
          await gate(sha, "failure", `CHG-${id}: kept off, the site was rolled back`);
          output("REPORTED", true);
          throw new Error("The site was rolled back while this version was being built, so it was kept off.");
        }
        await gate(sha, "success", `CHG-${id}: may go live`);
      }
      await wait(Number(env.POLL_SECONDS || 10));
    }
    throw new Error("The live address didn't switch to the new version in time.");
  },

  async abort() {
    await portal({ action: "abort", id: Number(env.CHANGE_ID), run: run() });
    if (env.RELEASE_SHA) await gate(env.RELEASE_SHA, "failure", `CHG-${env.CHANGE_ID}: stopped`);
  },

  async next() {
    let { approved, busy, recheck = [], beside = [] } = await portal({ action: "next" });
    const start = (workflow, sha) => github(`actions/workflows/${workflow}/dispatches`, { ref: "main", inputs: { sha } }).catch((e) => console.log(e.message));
    // Live, but nobody started its tests: the portal put it live itself, or the start was lost.
    for (const sha of beside) await start("release-tests.yml", sha);
    // The newest merge, in case neither the merge nor hosting started its release.
    const head = await github("commits/main");
    if (Date.now() - Date.parse(head.commit.committer.date) > 10 * 60_000) {
      const prs = (await github(`commits/${head.sha}/pulls`)).map((p) => ({ n: p.number, title: p.title.slice(0, 300) }));
      const { started, unbuilt: none } = prs.length ? await portal({ action: "merged", sha: head.sha, prs }) : { started: true };
      if (!started && !none) await start("release-start.yml", head.sha);
    }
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
