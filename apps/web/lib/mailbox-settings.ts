/**
 * DISC-CAMP-P0-02.5: the way to the one place a mailbox is connected, and back.
 *
 * `next` comes from the address bar, so it is only ever a page of the same business's
 * Discovery; anything else is dropped.
 */
export function mailboxSettingsHref(businessPath: string, next?: string): string {
  return `${businessPath}/admin/mailbox${next ? `?next=${encodeURIComponent(next)}` : ""}`;
}

export function mailboxReturnPath(businessPath: string, next: string | null | undefined): string | null {
  if (!next) return null;
  let url: URL;
  try {
    url = new URL(next, "https://internal.invalid");
  } catch {
    return null;
  }
  // Compared after parsing, so "..", "//" and backslashes cannot lead anywhere else.
  if (url.origin !== "https://internal.invalid" || !url.pathname.startsWith(`${businessPath}/discovery/`)) return null;
  return `${url.pathname}${url.search}`;
}
