import { describe, expect, it } from "vitest";
import { routePattern, stackWithoutMessage } from "./use-report-crash";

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
