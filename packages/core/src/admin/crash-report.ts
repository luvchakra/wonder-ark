import { brandName } from "../lib/brand";
import { createHash } from "node:crypto";

/**
 * HUB-03 / PLATFORM-P1-07.4: what a crash alert may say. An error's message can hold a
 * customer's name, email or typed text, and a real URL holds ids, business names and
 * tokens, so neither is ever stored or emailed. What is kept: the kind of error, the page's
 * route pattern (`/[businessSlug]/crm`), Next.js's own reference for finding the full error
 * in the server logs, and where in the code it happened.
 */
export type CrashInput = {
  source: "server" | "browser";
  error: unknown;
  /** The route pattern, never the visited URL. */
  route: string;
  /** render, route, action or proxy; empty for a browser crash. */
  routeType?: string;
};

export type Crash = {
  /** The same problem always gives the same key: platform.ops_alerts.alert_key. */
  key: string;
  severity: "warning" | "critical";
  message: string;
  details: { route: string; errorType: string; code: string | null; reference: string | null; frames: string[] };
};

const MAX_FRAMES = 6;

/** A visitor closing the page mid-response is not a crash. */
function isDisconnect(e: Record<string, unknown>): boolean {
  return e.name === "AbortError" || e.name === "ResponseAborted" || (e.code === "ECONNRESET" && e.message === "aborted");
}

/** Only real stack lines: a message can span lines, so anything else is dropped. A frame
 * naming a URL is kept only when it is one of our built files, since an inline script's
 * frame names the visited page. Next.js's and Node's own frames say nothing about the bug. */
function codeFrames(stack: unknown): string[] {
  if (typeof stack !== "string") return [];
  return stack
    .slice(0, 20_000)
    .split("\n")
    .filter((line) => /^(\s+at\s\S.*|[^\s@]*@https?:\/\/\S+):\d+:\d+\)?$/.test(line))
    .filter((line) => !/https?:\/\//.test(line) || line.includes("/_next/"))
    .filter((line) => !/node_modules\/|\(?node:/.test(line))
    .slice(0, MAX_FRAMES)
    .map((line) =>
      line
        .trim()
        .replace(/https?:\/\/[^/\s]+/g, "")
        .replace(/\?[^:\s)]*/g, "")
        .replace(/(file:\/\/)?\/var\/task\//g, "")
        .replace(/[^\w$.<>[\]()/:@ \-+~]/g, "")
        .slice(0, 200),
    );
}

/** The message with everything that varies between two runs of one bug removed. Only ever
 * hashed, to tell two bugs on one page apart. */
function messageShape(message: unknown): string {
  return String(message ?? "")
    .slice(0, 2_000)
    .replace(/"[^"]*"|'[^']*'|`[^`]*`/g, "?")
    .replace(/\S+@\S+/g, "?")
    .replace(/\b[0-9a-f-]*\d[0-9a-f-]*\b/gi, "?");
}

export function describeCrash(input: CrashInput): Crash | null {
  const e = (typeof input.error === "object" && input.error !== null ? input.error : { message: input.error }) as Record<string, unknown>;
  if (isDisconnect(e)) return null;

  const errorType = typeof e.name === "string" && /^[A-Za-z]\w{0,59}$/.test(e.name) ? e.name : "Error";
  const code = typeof e.code === "string" && /^([A-Z][A-Z0-9_]{2,30}|[0-9A-Z]{5})$/.test(e.code) ? e.code : null;
  const reference = typeof e.digest === "string" && /^\d{1,20}(@E\d{1,6})?$/.test(e.digest) ? e.digest : null;
  const route = /^\/[\w\-./[\]()@]{0,200}$/.test(input.route) ? input.route : "an unknown page";
  const hash = createHash("sha256")
    .update(JSON.stringify([input.routeType ?? "", route, errorType, code, messageShape(e.message)]))
    .digest("hex")
    .slice(0, 16);

  const where = input.source === "browser" ? `in the browser on ${route}` : input.routeType === "action" ? `while saving or running an action on ${route}` : `on ${route}`;
  return {
    key: `crash.${input.source}.${hash}`,
    severity: input.source === "server" ? "critical" : "warning",
    message: `${brandName()} crashed ${where} (${errorType}${code ? ` ${code}` : ""})`,
    details: { route, errorType, code, reference, frames: codeFrames(e.stack) },
  };
}
