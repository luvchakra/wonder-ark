import { test as base } from "@playwright/test";

/**
 * `test` for the specs that also run in Firefox (ARK-08). Playwright's Firefox sometimes misses
 * the page's load event: measured on /signup, 21 of 720 visits had fired it within a second
 * (`loadEventEnd` set, nothing still loading) while `page.goto` waited until its timeout.
 * There, goto and reload ask the page itself whether it has loaded: the same condition, read
 * from the browser instead of from the lost event. Other browsers are untouched.
 */
export const test = base.extend({
  page: async ({ page, browserName }, provide) => {
    if (browserName === "firefox") {
      const goto = page.goto.bind(page);
      const reload = page.reload.bind(page);
      const loaded = () => page.waitForFunction(() => document.readyState === "complete");
      page.goto = async (url, options) => {
        const response = await goto(url, { waitUntil: "commit", ...options });
        if (!options?.waitUntil) await loaded();
        return response;
      };
      page.reload = async (options) => {
        const response = await reload({ waitUntil: "commit", ...options });
        if (!options?.waitUntil) await loaded();
        return response;
      };
    }
    await provide(page);
  },
});
