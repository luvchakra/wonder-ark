"use client";

import { useParams, usePathname } from "next/navigation";
import { useEffect } from "react";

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

/**
 * HUB-03: tells the server that a page crashed in the browser, from an error boundary. An
 * error with a `digest` came from the server, which has already reported it. The message is
 * never sent, because it can contain customer data.
 */
export function useReportCrash(error: Error & { digest?: string }): void {
  const pathname = usePathname();
  const params = useParams();
  useEffect(() => {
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
