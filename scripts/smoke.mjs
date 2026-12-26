#!/usr/bin/env node
/**
 * ARK-01: runs the read-only checks in apps/web/smoke against a running site, for the release
 * workflows (docs/ops/releases.md).
 *
 *   node scripts/smoke.mjs <address> <report.json> [--signed] [--wait <minutes>]
 *
 *   --signed  the address is behind the Vercel sign-in: prove who is asking with the short-lived
 *             identity token GitHub signs for this run (Vercel's Trusted Sources). Nothing is stored.
 *             It also fails if a visitor without that token can get in.
 *   --wait    first wait until the address shows RELEASE_SHA
 *
 * The report path is relative to apps/web. The token is masked in the log and removed from the report.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const HEADER = "x-vercel-trusted-oidc-idp-token";
const env = process.env;
const web = fileURLToPath(new URL("../apps/web/", import.meta.url));

/** The addresses a token may go to: this project's own on Vercel, never whatever a caller passes. */
export function mayGetToken(address) {
  const { protocol, hostname } = new URL(address);
  return protocol === "https:" && (hostname === "wonderark-test.vercel.app" || /^wonderark-[a-z0-9-]+-luvchakras-projects\.vercel\.app$/.test(hostname));
}

/** Vercel's event gives an address with or without "https://". */
export const siteAddress = (text) => new URL(/^https?:\/\//.test(text) ? text : `https://${text}`).origin;

async function identity() {
  if (!env.ACTIONS_ID_TOKEN_REQUEST_URL) throw new Error('No GitHub identity here. The job needs "id-token: write".');
  const audience = encodeURIComponent(`https://github.com/${env.GITHUB_REPOSITORY_OWNER}`);
  const res = await fetch(`${env.ACTIONS_ID_TOKEN_REQUEST_URL}&audience=${audience}`, {
    headers: { Authorization: `Bearer ${env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` },
  });
  if (!res.ok) throw new Error(`GitHub gave no identity token (${res.status}).`);
  const { value } = await res.json();
  console.log(`::add-mask::${value}`);
  return value;
}

/** Does a visitor without the pass still meet the Vercel sign-in? */
export async function closed(site, ask = fetch) {
  const res = await ask(`${site}/api/version`, { redirect: "manual", signal: AbortSignal.timeout(10_000) });
  return res.status === 401 || (res.status === 302 && new URL(res.headers.get("location"), site).hostname === "vercel.com");
}

async function waitFor(site, signed, minutes) {
  const giveUp = Date.now() + minutes * 60_000;
  let last = "nothing";
  while (Date.now() < giveUp) {
    const headers = signed ? { [HEADER]: await identity() } : {};
    const res = await fetch(`${site}/api/version`, { headers, redirect: "manual", signal: AbortSignal.timeout(10_000) }).catch(() => null);
    const { version } = res?.ok ? await res.json().catch(() => ({})) : {};
    if (version?.length === 12 && env.RELEASE_SHA?.startsWith(version)) return console.log(`${site} shows ${version}`);
    last = version ?? (res ? `status ${res.status}` : "nothing");
    await new Promise((r) => setTimeout(r, 15_000));
  }
  throw new Error(`${site} didn't show this version within ${minutes} minutes. Its last answer: ${last}.`);
}

async function main([address, report, ...flags]) {
  if (!address || !report) throw new Error("Usage: node scripts/smoke.mjs <address> <report.json> [--signed] [--wait <minutes>]");
  const site = siteAddress(address);
  const signed = flags.includes("--signed");
  if (signed && !mayGetToken(site)) throw new Error(`${site} isn't one of this project's Vercel addresses, so it gets no identity token.`);
  if (flags.includes("--wait")) await waitFor(site, signed, Number(flags[flags.indexOf("--wait") + 1]));

  if (signed && !(await closed(site))) throw new Error(`${site} opens without the pass, so its Vercel sign-in is off.`);
  const token = signed ? await identity() : "";
  const { status } = spawnSync("npx", ["playwright", "test", "-c", "playwright.smoke.config.ts"], {
    cwd: web,
    stdio: "inherit",
    env: { ...env, SMOKE_URL: site, SMOKE_REPORT: report, SMOKE_TOKEN: token },
  });
  if (token && existsSync(`${web}${report}`)) writeFileSync(`${web}${report}`, readFileSync(`${web}${report}`, "utf8").replaceAll(token, "[token]"));
  process.exitCode = status ?? 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
