declare global {
  interface Window {
    /** Set by EarlyMenuTapScript; call once the drawer can open by itself. */
    __takeEarlyMenuTap?: () => boolean;
  }
}

/**
 * ARK-41 -- runs in <head>, before React. The menu buttons are on screen before the page's
 * script has loaded, and a tap in that gap used to be lost. This remembers it, and
 * SidebarProvider opens the drawer as soon as it can. Any number of early taps means
 * "open": someone who saw nothing happen and tapped again still wants the menu.
 */
export const EARLY_MENU_TAP_SCRIPT = `
(function () {
  try {
    var tapped = false;
    function remember(event) {
      if (event.target instanceof Element && event.target.closest("[data-menu-button]")) tapped = true;
    }
    document.addEventListener("click", remember, true);
    window.__takeEarlyMenuTap = function () {
      document.removeEventListener("click", remember, true);
      var was = tapped;
      tapped = false;
      return was;
    };
  } catch (e) {}
})();
`;

export function EarlyMenuTapScript() {
  return <script dangerouslySetInnerHTML={{ __html: EARLY_MENU_TAP_SCRIPT }} />;
}
