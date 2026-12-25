/** ARK-41: a tap on a menu button before the page's script has loaded still opens the menu. */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { EARLY_MENU_TAP_SCRIPT } from "./early-menu-tap-script";

vi.mock("./sidebar-context", () => ({ useSidebar: () => ({ open: false, setOpen: vi.fn() }) }));
const { SidebarFab } = await import("./sidebar-fab");
const { SidebarToggle } = await import("./sidebar-toggle");

class FakeElement {
  constructor(private readonly inMenuButton: boolean) {}
  closest(selector: string) {
    return selector === "[data-menu-button]" && this.inMenuButton ? this : null;
  }
}

function runScript() {
  const listeners = new Set<(event: { target: unknown }) => void>();
  const window: { __takeEarlyMenuTap?: () => boolean } = {};
  const document = {
    addEventListener: (_: string, fn: (event: { target: unknown }) => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: (event: { target: unknown }) => void) => listeners.delete(fn),
  };
  new Function("window", "document", "Element", EARLY_MENU_TAP_SCRIPT)(window, document, FakeElement);
  return {
    tap: (onMenu: boolean) => listeners.forEach((fn) => fn({ target: new FakeElement(onMenu) })),
    take: () => window.__takeEarlyMenuTap!(),
  };
}

describe("EarlyMenuTapScript", () => {
  it("remembers a tap on a menu button, and a second impatient tap doesn't cancel it", () => {
    const page = runScript();
    page.tap(true);
    page.tap(true);
    expect(page.take()).toBe(true);
  });

  it("ignores taps elsewhere", () => {
    const page = runScript();
    page.tap(false);
    expect(page.take()).toBe(false);
  });

  it("hands the tap over once, then leaves the buttons to React", () => {
    const page = runScript();
    page.tap(true);
    page.take();
    page.tap(true);
    expect(page.take()).toBe(false);
  });

  it("covers both menu buttons", () => {
    expect(renderToStaticMarkup(<SidebarToggle />)).toContain("data-menu-button");
    expect(renderToStaticMarkup(<SidebarFab />)).toContain("data-menu-button");
  });
});
