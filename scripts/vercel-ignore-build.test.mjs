import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

// ARK-01: apps/web/vercel-ignore-build.sh decides which merges Vercel builds. Exit 0 skips, 1 builds.

const repo = mkdtempSync(join(tmpdir(), "ignore-build-"));
after(() => rmSync(repo, { recursive: true, force: true }));
const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" }).trim();

function commit(...files) {
  for (const file of files) {
    mkdirSync(dirname(join(repo, file)), { recursive: true });
    writeFileSync(join(repo, file), `${Math.random()}`);
  }
  git("add", "-A");
  git("commit", "-qm", "x");
  return git("rev-parse", "HEAD");
}

git("init", "-q");
mkdirSync(join(repo, "apps/web"), { recursive: true });
cpSync(fileURLToPath(new URL("../apps/web/vercel-ignore-build.sh", import.meta.url)), join(repo, "apps/web/vercel-ignore-build.sh"));
commit("README.md");

function builds(before, extra = {}) {
  const { status } = spawnSync("bash", ["vercel-ignore-build.sh"], {
    cwd: join(repo, "apps/web"),
    env: { PATH: process.env.PATH, VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main", VERCEL_GIT_COMMIT_SHA: git("rev-parse", "HEAD"), VERCEL_GIT_PREVIOUS_SHA: before, ...extra },
  });
  return status !== 0;
}
const changed = (...files) => {
  const before = git("rev-parse", "HEAD");
  commit(...files);
  return builds(before);
};

test("a merge that changes only docs, migrations, workflows or tests isn't built", () => {
  for (const file of ["docs/a.md", ".github/workflows/ci.yml", "scripts/release.mjs", "supabase/migrations/1.sql", "apps/web/e2e/a.spec.ts", "apps/web/smoke/a.spec.ts", "apps/web/tests/helper.ts", "apps/web/playwright.config.ts", "apps/web/playwright.smoke.config.ts", "apps/web/proxy.test.ts", "packages/core/src/a.test.tsx"])
    assert.equal(changed(file), false, file);
});

test("a merge that changes what the app is made of is built, also beside a test", () => {
  for (const file of ["apps/web/app/page.tsx", "apps/web/public/a.svg", "apps/web/vercel.json", "packages/core/src/a.ts", "packages/core/src/tests/a.ts", "package.json", "package-lock.json"])
    assert.equal(changed(file, "apps/web/e2e/a.spec.ts"), true, file);
});

test("a file moved out of the app counts as a change", () => {
  const before = commit("apps/web/lib/a.ts");
  mkdirSync(join(repo, "apps/web/e2e"), { recursive: true });
  git("mv", "apps/web/lib/a.ts", "apps/web/e2e/a.ts");
  git("commit", "-qm", "x");
  assert.equal(builds(before), true);
});

test("a change that waited behind a skipped merge is still built", () => {
  const before = git("rev-parse", "HEAD");
  commit("apps/web/app/page.tsx");
  commit("docs/b.md");
  assert.equal(builds(before), true);
});

test("any doubt builds: no known version, one that isn't in the copy, or the same one again", () => {
  assert.equal(builds(""), true);
  assert.equal(builds("0".repeat(40)), true);
  assert.equal(builds(git("rev-parse", "HEAD")), true);
});

test("previews are skipped, except the test site", () => {
  const before = git("rev-parse", "HEAD");
  assert.equal(builds(before, { VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "x" }), false);
  assert.equal(builds(before, { VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "test-site" }), true);
  assert.equal(builds(before, { VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "x", WONDERARK_TEST_SITE: "1" }), true);
});
