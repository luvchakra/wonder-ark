import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";
import { refuseTarget } from "./e2e/support/target";

// The test runner (not just `next dev`) needs the Supabase URL/keys for the two-tenant
// fixtures (e2e/support/tenants.ts) and the API-level security specs. Values already in
// the environment win, so CI can inject them as secrets instead.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

/**
 * Critical-path smoke suite (docs/testing/e2e-playwright.md has the full rationale and
 * setup instructions). Supersedes docs/testing/TESTING_STRATEGY.md §5's earlier "hold
 * off on Playwright until the shell/navigation layer stops churning" note -- that
 * routing/rename churn is done (business-slug routing, module URL renames), so this is
 * the point that note itself said to revisit it.
 *
 * This suite needs a real, reachable Supabase project (the same one `next dev` already
 * points NEXT_PUBLIC_SUPABASE_URL/NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY at) and a real
 * signed-in test account -- it exercises real authorization and real data, never
 * UI-only checks (CLAUDE.md's own "use real authorization... do not fake security
 * behavior with UI-only checks" principle applies just as much to the tests as the app).
 * It will not run anywhere that can't reach that Supabase project.
 */
const PORT = process.env.PLAYWRIGHT_PORT ?? "3100";
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${PORT}`;
const isCI = Boolean(process.env.CI);
// Never against production data: a local app and a local Supabase stack only
// (e2e/support/target.ts, docs/testing/what-runs-where.md).
const refused = refuseTarget({
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  baseUrl: baseURL,
  remoteIsNotProduction: process.env.E2E_REMOTE_IS_NOT_PRODUCTION === "1",
});
if (refused) throw new Error(`Refusing to run E2E: ${refused}`);
/** Seeding the e2e-qa fixtures needs the service-role key AND the explicit
 * E2E_ALLOW_FIXTURES=1 "this project is safe to seed" switch (support/tenants.ts). Without
 * both, every spec that needs a seeded account reports BLOCKED (its project isn't run)
 * instead of failing or faking a pass -- the WonderWorks approach; the signed-out specs
 * still run. */
const adminAvailable = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.E2E_ALLOW_FIXTURES === "1",
);
/** E2E_SELF_PROVISION=1: the suite seeds its own e2e-qa tenants (e2e/tenants.setup.ts)
 * and signs in as the seeded owner instead of a hand-made E2E_TEST_EMAIL account. */
const selfProvision = process.env.E2E_SELF_PROVISION === "1" && adminAvailable;
/** The signed-in desktop/mobile specs need either the seeded owner or a hand-made account. */
const signInAvailable = selfProvision || Boolean(process.env.E2E_TEST_EMAIL && process.env.E2E_TEST_PASSWORD);
/** Projects that can't run in this environment, reported once rather than silently dropped. */
const ACCOUNT_PROJECTS = ["tenants", "tenants-teardown", "security", "multi-user", "multi-user-mobile", "platform-setup", "platform", "platform-mobile", "platform-switches", "iphone-screens"];
const SIGNED_IN_PROJECTS = ["setup", "desktop", "mobile", "iphone-setup", "iphone"];
const blocked = [...(adminAvailable ? [] : ACCOUNT_PROJECTS), ...(signInAvailable ? [] : SIGNED_IN_PROJECTS)];
if (blocked.length > 0) {
  console.log(
    `BLOCKED (not run): ${blocked.join(", ")} -- ${adminAvailable ? "" : "seeding the e2e-qa accounts needs SUPABASE_SERVICE_ROLE_KEY and E2E_ALLOW_FIXTURES=1; "}${signInAvailable ? "" : "no account to sign in as (E2E_SELF_PROVISION=1 with the service-role key, or E2E_TEST_EMAIL/E2E_TEST_PASSWORD)"}`,
  );
}
/** The projects that sign in as the seeded platform admin (e2e/platform/). A module's
 * platform-wide switch closes it to every business, and publishing a new name renames the app
 * for everyone, so those specs may not overlap any other, nor each other:
 * in a full run it waits for every other project, and is reported as not run if one failed.
 * A run of chosen files sets E2E_SPECS, because Playwright runs a project's dependencies in
 * full whatever the filter; there, one worker keeps the files from overlapping. */
const SWITCHES_SPEC = /module-switches\.spec\.ts|branding\.publish\.spec\.ts/;
const chosenSpecs = process.env.E2E_SPECS?.trim() ?? "";
/** Comma-separated extra engines for the cross-browser smoke ("firefox,webkit"; WebKit is
 * Safari's engine). The nightly run sets both (ARK-08); elsewhere it's opt-in, because they
 * need `npx playwright install firefox webkit`. */
const extraBrowsers = (process.env.E2E_BROWSERS ?? "").split(",").map((b) => b.trim()).filter(Boolean);
const everyOtherProject = ["security", "multi-user", "unauthenticated", "desktop", "mobile", "platform", "platform-mobile", ...extraBrowsers.map((engine) => `smoke-${engine}`), ...(extraBrowsers.includes("webkit") ? ["iphone", "iphone-screens"] : [])];
/** Safari on an iPhone (ARK-40). launchOptions: PLAYWRIGHT_CHROMIUM_PATH is never a WebKit binary. */
const IPHONE = { ...devices["iPhone 15"], launchOptions: {} };

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: isCI,
  // One retry in CI: a test that passes only on it is reported as flaky
  // (scripts/e2e-summary.mjs) so it gets a root cause, never as a pass.
  retries: isCI ? 1 : 0,
  workers: SWITCHES_SPEC.test(chosenSpecs) ? 1 : isCI ? 2 : undefined,
  // results.json feeds the run summary (passed / failed / flaky / not run and the slowest
  // spec files); it sits in the output folder, which is cleared at the start of a run.
  reporter: isCI
    ? [["list"], ["html", { open: "never" }], ["json", { outputFile: "test-results/results.json" }]]
    : "list",
  timeout: 30_000,
  // E2E_EXPECT_TIMEOUT raises the per-assertion wait (still a wait on real UI state, never a
  // sleep) for environments far from the database region, where a server action's several
  // round trips can exceed 10 s.
  expect: { timeout: Number(process.env.E2E_EXPECT_TIMEOUT ?? 10_000) },

  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    // Escape hatch for a sandboxed/offline environment that already has a Chromium
    // binary pre-baked at a nonstandard path and can't reach the network to download
    // the exact revision this @playwright/test version expects (`npx playwright
    // install` normally handles this) -- unset in every normal local/CI run.
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH }
      : undefined,
  },

  // Only starts a server when PLAYWRIGHT_BASE_URL isn't already pointing at one (a
  // running local dev server, a Vercel preview, staging) -- CI and local runs both
  // commonly point this at an already-deployed environment instead of building one here.
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: `npm run dev -- --port ${PORT}`,
        url: baseURL,
        reuseExistingServer: !isCI,
        timeout: 120_000,
      },

  projects: ([
    // Two-tenant fixtures (support/tenants.ts): seeded once, removed after every
    // dependent project has finished, pass or fail.
    {
      name: "tenants",
      testMatch: /tenants\.setup\.ts/,
      teardown: "tenants-teardown",
    },
    { name: "tenants-teardown", testMatch: /tenants\.teardown\.ts/ },

    // API/HTTP-level security suite: direct PostgREST calls with real user JWTs, and
    // direct requests to route handlers -- the "bypass the UI" half of every
    // authorization/tenant-isolation/licensing check (e2e/security/).
    {
      name: "security",
      testMatch: /(^|\/)security\/.*\.spec\.ts/,
      dependencies: ["tenants"],
      use: { ...devices["Desktop Chrome"] },
    },

    // Browser half of the multi-user suite: signs in as each seeded role through the
    // real login form (e2e/multi-user/).
    {
      name: "multi-user",
      testMatch: /(^|\/)multi-user\/.*\.spec\.ts/,
      testIgnore: /\.mobile\.spec\.ts/,
      dependencies: ["tenants"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "multi-user-mobile",
      testMatch: /(^|\/)multi-user\/.*\.mobile\.spec\.ts/,
      dependencies: ["tenants"],
      use: { ...devices["Pixel 7"] },
    },

    // The Platform Administration portal in normal use (e2e/platform/): the seeded platform
    // admin enrols a second factor once, and every spec reuses that session.
    {
      name: "platform-setup",
      testMatch: /(^|\/)platform\.setup\.ts/,
      dependencies: ["tenants"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "platform",
      testMatch: /(^|\/)platform\/.*\.spec\.ts/,
      testIgnore: SWITCHES_SPEC,
      dependencies: ["platform-setup"],
      use: { ...devices["Desktop Chrome"], storageState: "playwright/.auth/platform-admin.json" },
    },
    {
      name: "platform-mobile",
      testMatch: /(^|\/)platform\/pages\.spec\.ts/,
      grep: /ADM-01/,
      dependencies: ["platform-setup"],
      use: { ...devices["Pixel 7"], storageState: "playwright/.auth/platform-admin.json" },
    },
    {
      name: "platform-switches",
      testMatch: SWITCHES_SPEC,
      workers: 1,
      dependencies: ["platform-setup", ...(chosenSpecs ? [] : everyOtherProject.filter((name) => !blocked.includes(name)))],
      use: { ...devices["Desktop Chrome"], storageState: "playwright/.auth/platform-admin.json" },
    },
    ...extraBrowsers.map((engine) => ({
      name: `smoke-${engine}`,
      testMatch: /(^|\/)unauthenticated\/.*\.spec\.ts/,
      // As for "unauthenticated" below: auth.spec.ts reads a seeded email.
      dependencies: selfProvision ? ["tenants"] : [],
      // launchOptions: PLAYWRIGHT_CHROMIUM_PATH is a Chromium binary, never one for these.
      use: { ...(engine === "webkit" ? devices["Desktop Safari"] : devices["Desktop Firefox"]), launchOptions: {} },
    })),

    // ARK-40: the signed-in screens in WebKit at iPhone size, whenever WebKit is asked for.
    // It signs in through the login form in WebKit itself, so a session Safari would not
    // keep fails "iphone-setup" instead of being hidden by cookies saved from Chromium.
    ...(extraBrowsers.includes("webkit")
      ? [
          {
            name: "iphone-setup",
            testMatch: /auth\.setup\.ts/,
            dependencies: selfProvision ? ["tenants"] : [],
            use: IPHONE,
          },
          {
            name: "iphone",
            testMatch: /(^|\/)(authenticated|iphone)\/.*\.spec\.ts/,
            dependencies: ["iphone-setup"],
            use: { ...IPHONE, storageState: "playwright/.auth/iphone-user.json" },
          },
          // Overflow, labels and browser errors on the key screens (multi-user/quality.spec.ts).
          {
            name: "iphone-screens",
            testMatch: /(^|\/)multi-user\/quality\.spec\.ts/,
            grep: /mobile-390/,
            dependencies: ["tenants"],
            use: IPHONE,
          },
        ]
      : []),

    // Unauthenticated flows -- must run with a clean, signed-out context, so they
    // never load the shared storageState the other projects depend on. Anchored with
    // (^|\/) so this never accidentally matches "un" + "authenticated/..." too (a plain
    // substring match on "authenticated/" does, since "unauthenticated/" contains it).
    {
      name: "unauthenticated",
      testMatch: /(^|\/)unauthenticated\/.*\.spec\.ts/,
      // Self-provisioned runs read a seeded (registered) email in auth.spec.ts.
      dependencies: selfProvision ? ["tenants"] : [],
      use: { ...devices["Desktop Chrome"] },
    },

    // One real UI login, saved once and reused -- avoids re-authenticating in every
    // test file (slow, and hammers the real Supabase Auth API for no reason).
    {
      name: "setup",
      testMatch: /auth\.setup\.ts/,
      dependencies: selfProvision ? ["tenants"] : [],
      use: { ...devices["Desktop Chrome"] },
    },

    {
      name: "desktop",
      testMatch: /(^|\/)authenticated\/.*\.spec\.ts/,
      dependencies: ["setup"],
      use: {
        ...devices["Desktop Chrome"],
        storageState: "playwright/.auth/user.json",
      },
    },

    // Mobile viewport of the same authenticated specs -- CLAUDE.md's own platform-wide
    // rule (any table-of-rows page collapses to cards below `md`) has caused enough real
    // regressions this session (crashes, cramped layouts) that every authenticated spec
    // running at a real phone viewport, not just a couple of dedicated ones, is the
    // point: it catches "renders fine at 1280px, broken at 390px" without a second,
    // hand-maintained copy of every test.
    {
      name: "mobile",
      testMatch: /(^|\/)authenticated\/.*\.spec\.ts/,
      dependencies: ["setup"],
      use: {
        ...devices["Pixel 7"],
        storageState: "playwright/.auth/user.json",
      },
    },
  ]).filter((project) => !blocked.includes(project.name)),
});
