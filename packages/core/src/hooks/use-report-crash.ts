"use client";

import { useParams, usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/** The visited path with each dynamic part replaced by its name, so no business name or id
 * leaves the browser: /acme/crm/42 becomes /[businessSlug]/crm/[id]. */
export function routePattern(pathname: string, params: Record<string, string | string[] | undefined>): string {
  const names = new Map<string, string>();
  for (const [name, value] of Object.entries(params)) {
    for (const part of [value ?? []].flat()) names.set(safeDecode(part), `[${name}]`);
  }
  return pathname
    .split("/")
    .map((part) => names.get(safeDecode(part)) ?? part)
    .join("/");
}

function safeDecode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/** Shown while the page reloads. */
export const RELOADING_TEXT = "The app was updated while this page was open. Loading the latest version. If nothing happens, refresh the page.";

const RELOADED_AT = "wonderark.reloaded-for-update";
/** Failing again this soon after a reload means the reload didn't help: show the error. */
const RELOAD_AGAIN_AFTER_MS = 60_000;

/**
 * Whether the error only means that the app was updated while this page was open: its button
 * calls a server action, or needs a file, that the new version no longer has. Nothing ran on
 * the server, and a reload fixes it. False right after such a reload, so it can never loop.
 */
export function needsReload(error: Error, storage: Pick<Storage, "getItem"> | undefined, now: number): boolean {
  if (error.name !== "UnrecognizedActionError" && error.name !== "ChunkLoadError") return false;
  try {
    return storage !== undefined && now - Number(storage.getItem(RELOADED_AT) ?? 0) > RELOAD_AGAIN_AFTER_MS;
  } catch {
    return false;
  }
}

function tabStorage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.sessionStorage;
  } catch {
    return undefined; // Blocked by the browser's settings.
  }
}

/**
 * HUB-03: what an error boundary does about the error it caught. A page left open while the
 * app was updated is reloaded: returns true, and the boundary says so instead of showing an
 * error. Any other browser crash is reported to the server. An error with a `digest` came
 * from the server, which has already reported it. The message is never sent, because it can
 * contain customer data.
 */
export function useReportCrash(error: Error & { digest?: string }): boolean {
  const pathname = usePathname();
  const params = useParams();
  const [reloading] = useState(() => needsReload(error, tabStorage(), Date.now()));
  useEffect(() => {
    if (reloading) {
      try {
        window.sessionStorage.setItem(RELOADED_AT, String(Date.now()));
        window.location.reload();
      } catch {
        // Without the note above a reload could loop, so leave it to the person.
      }
      return;
    }
    if (error.digest) return;
    void fetch("/api/crash-report", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: error.name, stack: stackWithoutMessage(error), route: routePattern(pathname ?? "", params ?? {}) }),
      keepalive: true,
    }).catch(() => {});
    // Once per error: the path is the one it happened on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);
  return reloading;
}

/** Only the lines naming our built files; the first lines of a stack repeat the message. */
export function stackWithoutMessage(error: Error): string {
  return (error.stack ?? "")
    .split("\n")
    .filter((line) => /\/_next\/\S+:\d+:\d+\)?$/.test(line))
    .slice(0, 10)
    .join("\n")
    .slice(0, 4_000);
}
