import { expect, test } from "./support";

/** ARK-01: the parts behind the pages. Nothing here signs in, sends or saves. */
test("it is the version being released", async ({ request }) => {
  test.skip(!process.env.RELEASE_SHA, "No version to compare with.");
  const { version } = await (await request.get("/api/version")).json();
  expect(version).toHaveLength(12);
  expect(process.env.RELEASE_SHA!.slice(0, 12)).toBe(version);
});

test("the site reads its database", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(await res.json()).toEqual({ database: "ok" });
});

for (const path of ["/dashboard", "/platform"])
  test(`${path} is closed to visitors`, async ({ request, baseURL }) => {
    const res = await request.get(path);
    expect(res.status()).toBe(307);
    expect(new URL(res.headers().location, baseURL).pathname).toBe("/login");
  });

test("the scheduled jobs refuse a caller without the secret", async ({ request }) => {
  expect((await request.get("/api/cron/drain-events")).status()).toBe(401);
});

test("the public API refuses a caller without a key", async ({ request }) => {
  expect((await request.get("/api/v1/customers")).status()).toBe(401);
});
