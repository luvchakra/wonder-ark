import assert from "node:assert/strict";
import { test } from "node:test";
import { dataChange, founderCheck, jobSuite, readSuite, ticketsIn } from "./release.mjs";
import { closed, mayGetToken, siteAddress } from "./smoke.mjs";

// ARK-01: scripts/release.mjs is shared by every WonderApps app (docs/ops/releases.md).

test("tickets: every one mentioned, and only those it says it fixes", () => {
  assert.deepEqual(ticketsIn("Fixes ARK-12 and HUB-13.\nRefs ARK-20. See PR-9."), { tickets: ["ark-12", "hub-13", "ark-20"], fixes: ["ark-12", "hub-13"] });
});

test("founder check: its steps, and nothing when it says none", () => {
  assert.equal(founderCheck("x\n\nFounder check:\n1. Open /pricing\n2. Read it\n\nMore"), "1. Open /pricing\n2. Read it");
  for (const none of ["", "Founder check: none", "Founder check:\n\nOther"]) assert.equal(founderCheck(none), "");
});

test("a migration that removes stored data is found; policies, comments and function bodies don't count", () => {
  assert.deepEqual(dataChange("drop policy p on core.a; -- drop table b\ncreate function f() returns void as $$ begin delete from x; end $$ language plpgsql;"), []);
  assert.equal(dataChange("alter table core.a drop column b;").length, 1);
});

test("several test reports joined into one file are counted together", () => {
  const one = '<testsuites><testcase name="a" time="1"/></testsuites>';
  const two = '<testsuites><testcase name="b" time="1"><failure message="no">x</failure></testcase></testsuites>';
  const suite = readSuite("Unit tests", `${one}\n${two}`);
  assert.deepEqual([suite.passed, suite.failed, suite.problems[0].title], [1, 1, "b"]);
});

test("a pull request's jobs become one suite, without the reporting jobs", () => {
  const suite = jobSuite({ unit: { result: "success" }, db: { result: "skipped" }, "report-start": { result: "failure" } });
  assert.deepEqual([suite.passed, suite.failed], [1, 0]);
});

test("the identity token goes only to this project's own Vercel addresses", () => {
  assert.equal(siteAddress("wonderark-abc123-luvchakras-projects.vercel.app"), "https://wonderark-abc123-luvchakras-projects.vercel.app");
  for (const ok of ["https://wonderark-test.vercel.app", "https://wonderark-abc123-luvchakras-projects.vercel.app"]) assert.ok(mayGetToken(ok), ok);
  for (const no of ["http://wonderark-test.vercel.app", "https://ark.wonderapps.biz", "https://wonderark-test.vercel.app.evil.com", "https://evil-luvchakras-projects.vercel.app"])
    assert.ok(!mayGetToken(no), no);
});

test("a private address counts as closed only when the Vercel sign-in answers", async () => {
  const site = "https://wonderark-test.vercel.app";
  const answer = (status, location) => async () => ({ status, headers: new Headers(location ? { location } : {}) });
  assert.equal(await closed(site, answer(401)), true);
  assert.equal(await closed(site, answer(302, "https://vercel.com/sso-api?url=x")), true);
  assert.equal(await closed(site, answer(200)), false);
  assert.equal(await closed(site, answer(302, "/login")), false);
});
