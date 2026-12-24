import { describe, expect, it } from "vitest";
import { describeCrash } from "./crash-report";

function failure(message: string, extra: Record<string, unknown> = {}) {
  const error = new TypeError(message);
  error.stack = `TypeError: ${message}\n    at loadParty (/var/task/apps/web/.next/server/chunks/12.js:4:210)\n    at async Page (file:///var/task/apps/web/.next/server/app/[businessSlug]/page.js:1:99)\n    at run (node:internal/async_hooks:80:14)\n    at trace (/var/task/node_modules/next/dist/tracer.js:1:2)`;
  return Object.assign(error, extra);
}
const server = (error: unknown, route = "/[businessSlug]/crm") => describeCrash({ source: "server", error, route, routeType: "render" });

describe("describeCrash (HUB-03)", () => {
  it("never carries the error's message, even one that spans lines or looks like a stack", () => {
    const crash = server(failure("No party Asha Rao asha@example.com\n    at Asha's house, 98765 43210\n+91 98765"))!;
    const text = JSON.stringify(crash);
    expect(text).not.toMatch(/asha|98765|house/i);
    expect(crash.message).toBe("WonderArk crashed on /[businessSlug]/crm (TypeError)");
    expect(crash.details.frames).toEqual([
      "at loadParty (apps/web/.next/server/chunks/12.js:4:210)",
      "at async Page (apps/web/.next/server/app/[businessSlug]/page.js:1:99)",
    ]);
  });

  it("gives one bug one key whoever hits it, and different bugs different keys", () => {
    const key = (message: string, route?: string) => server(failure(message), route)!.key;
    expect(key('No row for "Asha" 41')).toBe(key('No row for "Ravi" 977'));
    expect(key("Missing 5f0c1f52-8d0e-4d7a-9d53-0f3c1a2b4c5d")).toBe(key("Missing 0b1c1f52-1d0e-4d7a-8d53-0f3c1a2b4c5e"));
    expect(key("No row")).not.toBe(key("Timed out"));
    expect(key("No row")).not.toBe(key("No row", "/[businessSlug]/finance"));
    expect(key("x")).toMatch(/^crash\.server\.[0-9a-f]{16}$/);
  });

  it("drops a name, code, reference or route that isn't of the expected shape", () => {
    const crash = server({ name: "Asha Rao <a@b.c>", code: "asha@example.com", digest: "asha", stack: 4 }, "/acme?token=secret")!;
    expect(crash.details).toEqual({ route: "an unknown page", errorType: "Error", code: null, reference: null, frames: [] });
    expect(server(failure("x", { code: "23505", digest: "123456" }))!.details).toMatchObject({ code: "23505", reference: "123456" });
  });

  it("keeps only our own files from a browser stack, without the host", () => {
    const stack = "Error: hi\n    at a (https://acme.ark.example/_next/static/chunks/9.js?dpl=x:1:2)\n    at b (https://acme.ark.example/acme/crm/42:3:4)\nc@https://acme.ark.example/_next/static/chunks/8.js:5:6";
    const crash = describeCrash({ source: "browser", error: { name: "Error", stack }, route: "/[businessSlug]" })!;
    expect(crash.details.frames).toEqual(["at a (/_next/static/chunks/9.js:1:2)", "c@/_next/static/chunks/8.js:5:6"]);
    expect(crash.severity).toBe("warning");
  });

  it("ignores a visitor who left, and copes with a thrown non-error", () => {
    expect(server(Object.assign(new Error("aborted"), { code: "ECONNRESET" }))).toBeNull();
    expect(server("boom")!.details.errorType).toBe("Error");
    expect(server(null)).not.toBeNull();
  });
});
