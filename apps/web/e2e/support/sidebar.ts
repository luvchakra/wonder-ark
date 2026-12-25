import { expect, type Page } from "@playwright/test";

/**
 * The navigation rail is permanent from `lg` up and a slide-over drawer below it, and
 * every authenticated spec runs at both a desktop and a phone viewport (see
 * playwright.config.ts's `desktop`/`mobile` projects) -- so a spec that needs the nav
 * on screen asks for it here rather than assuming either shape. The toggle is rendered
 * at every viewport but `lg:hidden`, so its visibility is what tells the two apart.
 *
 * The button is on screen before the page's script has loaded, and a tap in that gap does
 * nothing (every browser; WebKit hits it most, ARK-40), so tap again until the drawer opens.
 * Once open the button reads "Close sidebar", so a repeat never shuts it.
 */
export async function openSidebar(page: Page): Promise<void> {
  const toggle = page.getByRole("button", { name: "Open sidebar" });
  await expect(async () => {
    if (await toggle.isVisible()) await toggle.click({ timeout: 1_000 });
    await expect(page.locator('nav[aria-label="Main"]')).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

/**
 * Nav sections inside a module start folded unless they hold the current page (see
 * packages/core/src/lib/nav-group-folds.ts), so a section's links are not in the DOM
 * until its heading is clicked. A spec that needs one on screen unfolds it here rather
 * than assuming it is already open. Idempotent: a section already open stays open.
 */
export async function expandNavGroup(page: Page, heading: string): Promise<void> {
  const toggle = page.getByRole("button", { name: heading, exact: true });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}
