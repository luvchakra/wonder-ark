import { describe, expect, it } from "vitest";
import { needsReload, routePattern, stackWithoutMessage } from "./use-report-crash";

describe("browser crash reports (HUB-03)", () => {
  it("replaces every dynamic part of the path", () => {
    expect(routePattern("/acme%20co/crm/42", { businessSlug: "acme co", id: "42" })).toBe("/[businessSlug]/crm/[id]");
    expect(routePattern("/docs/a/b", { slug: ["a", "b"] })).toBe("/docs/[slug]/[slug]");
    expect(routePattern("/p/%E0", {})).toBe("/p/%E0");
  });

  it("sends no line of the message", () => {
    const error = new Error("Asha");
    error.stack = "Error: Asha\nRao\n    at a (https://x.example/_next/static/1.js:1:2)\n    at b (https://x.example/acme:1:2)";
    expect(stackWithoutMessage(error)).toBe("    at a (https://x.example/_next/static/1.js:1:2)");
  });
});

describe("a page left open while the app was updated (HUB-03)", () => {
  const named = (name: string) => Object.assign(new Error("x"), { name });
  const storage = (value: string | null) => ({ getItem: () => value });
  const now = 1_800_000_000_000;

  it("reloads when the new version no longer has the page's action or file", () => {
    expect(needsReload(named("UnrecognizedActionError"), storage(null), now)).toBe(true);
    expect(needsReload(named("ChunkLoadError"), storage(null), now)).toBe(true);
    expect(needsReload(named("UnrecognizedActionError"), storage(String(now - 3_600_000)), now)).toBe(true);
  });

  it("leaves every other crash to be shown and reported", () => {
    expect(needsReload(named("TypeError"), storage(null), now)).toBe(false);
  });

  it("never loops: not right after a reload, nor when the reload can't be remembered", () => {
    expect(needsReload(named("ChunkLoadError"), storage(String(now - 5_000)), now)).toBe(false);
    expect(needsReload(named("ChunkLoadError"), undefined, now)).toBe(false);
    const blocked = { getItem: () => { throw new Error("blocked"); } };
    expect(needsReload(named("ChunkLoadError"), blocked, now)).toBe(false);
  });
});
