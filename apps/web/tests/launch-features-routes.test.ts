import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LAUNCH_FEATURES } from "@cofounderai/core/lib/launch-features";

/** PLATFORM-P1-16.1 -- a hidden path that names no real folder hides nothing: a renamed page
 * would quietly come back into view. */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "app", "(dashboard)", "[businessSlug]");

function folderFor(path: string): string {
  return path.split("/").reduce((dir, segment) => {
    if (segment !== "*") return join(dir, segment);
    return join(dir, readdirSync(dir).find((name) => name.startsWith("[")) ?? "missing");
  }, ROOT);
}

describe("every launch feature path is a real page folder", () => {
  for (const path of LAUNCH_FEATURES.flatMap((feature) => feature.paths)) {
    it(path, () => expect(existsSync(folderFor(path)), folderFor(path)).toBe(true));
  }
});
