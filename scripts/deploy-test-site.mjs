#!/usr/bin/env node
/**
 * ARK-01: puts one branch on the test site (docs/ops/test-environment.md).
 *
 *   npm run deploy:test                     the latest main
 *   npm run deploy:test -- <branch>         a pushed branch, to try it before merging
 *
 * Builds the branch as a Vercel preview, which runs on the test database, waits for it, then
 * moves the test address to it. Until then the address keeps showing the previous version.
 * It uses one of the day's shared deployments (docs/ops/vercel-build-slots.md).
 * VERCEL_TOKEN is needed on your own computer; in a Claude thread the network adds it.
 */
const API = "https://api.vercel.com";
const TEAM = "team_PwlUHuFn41xbcHeTQHmD2j5l";
const PROJECT = "prj_vUT3LclBzFBCNMxN8VRiyMARoAaQ";
const TEST_HOST = "wonderark-test.vercel.app";
const LIVE_DATABASE = "jazdtomcgqjxjueedmck";
const WAIT_MS = 15 * 60_000;

async function vercel(path, body) {
  const response = await fetch(`${API}${path}${path.includes("?") ? "&" : "?"}teamId=${TEAM}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${process.env.VERCEL_TOKEN || "set-by-the-network"}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Vercel answered ${response.status} on ${path}: ${json.error?.message ?? "no reason given"}`);
  return json;
}

async function main() {
  const ref = process.argv[2] ?? "main";
  const project = await vercel(`/v9/projects/${PROJECT}`);

  // Never build a preview that would run on the live database.
  const { envs } = await vercel(`/v9/projects/${PROJECT}/env`);
  const urls = envs.filter((env) => env.key === "NEXT_PUBLIC_SUPABASE_URL" && env.target.includes("preview"));
  if (urls.length !== 1 || urls[0].target.length !== 1 || !urls[0].value || urls[0].value.includes(LIVE_DATABASE)) {
    throw new Error("Vercel's preview setting NEXT_PUBLIC_SUPABASE_URL isn't the test database's address. Nothing was deployed.");
  }

  const deployment = await vercel("/v13/deployments", {
    name: project.name,
    project: PROJECT,
    gitSource: { type: "github", repoId: project.link.repoId, ref },
    build: { env: { WONDERARK_TEST_SITE: "1" } },
  });
  if (deployment.target === "production") throw new Error(`${deployment.id} was created as a live deployment. Cancel it in Vercel.`);
  console.log(`Building ${ref} (${deployment.id})...`);

  const giveUp = Date.now() + WAIT_MS;
  for (;;) {
    const { readyState, errorMessage } = await vercel(`/v13/deployments/${deployment.id}`);
    if (readyState === "READY") break;
    if (readyState === "ERROR" || readyState === "CANCELED") throw new Error(`The build ended as ${readyState}. ${errorMessage ?? ""}`);
    if (Date.now() > giveUp) throw new Error(`Still ${readyState} after 15 minutes. The test address was not moved.`);
    await new Promise((resolve) => setTimeout(resolve, 10_000));
  }

  await vercel(`/v2/deployments/${deployment.id}/aliases`, { alias: TEST_HOST });
  console.log(`https://${TEST_HOST} now shows ${ref}.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
