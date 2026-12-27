import { defineConfig, devices } from "@playwright/test";

/**
 * Quick checks of a site that is already running (docs/ops/releases.md): the test site, the
 * version about to go live, then the live site. They only read, because the last two use the
 * live database. The full suite is playwright.config.ts.
 *
 *   SMOKE_URL=https://ark.wonderapps.biz npx playwright test -c playwright.smoke.config.ts
 */
if (!process.env.SMOKE_URL) throw new Error("SMOKE_URL is not set.");

export default defineConfig({
  testDir: "smoke",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  // Under the five minutes GitHub's identity token is good for (scripts/smoke.mjs).
  globalTimeout: 4 * 60_000,
  outputDir: "test-results/smoke",
  reporter: [["list"], ["json", { outputFile: process.env.SMOKE_REPORT || "test-results/smoke.json" }]],
  use: {
    baseURL: process.env.SMOKE_URL,
    // GitHub's machines come with Chrome, so the live check downloads no browser there.
    channel: process.env.SMOKE_CHANNEL || undefined,
    // As in playwright.config.ts: a Chromium that is already on the machine.
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : undefined,
  },
  projects: [
    // Each page is opened once, on a phone: that is how most people open them.
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, testMatch: /services\.spec\.ts/ },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /pages\.spec\.ts/ },
  ],
});
