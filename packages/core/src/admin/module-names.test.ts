import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { moduleAppName, withAppNames } from "./module-names";

describe("module names in the admin portal (ARK-36)", () => {
  it("uses the app's names in place of the catalogue's old ones", () => {
    const rows = [
      { key: "fsm", name: "Field Service", description: "kept" },
      { key: "gst", name: "GST", description: null },
    ];
    expect(withAppNames(rows)).toEqual([
      { key: "fsm", name: "Service", description: "kept" },
      { key: "gst", name: "Finance", description: null },
    ]);
  });

  it("keeps what it was given for a module the app doesn't know", () => {
    expect(withAppNames([{ key: "new", name: "New module" }])).toEqual([{ key: "new", name: "New module" }]);
    expect(moduleAppName("new")).toBe("new");
  });

  it("covers every admin file that reads module names from the catalogue", () => {
    const readers = readdirSync(__dirname)
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
      .map((file) => ({ file, source: readFileSync(join(__dirname, file), "utf8") }))
      .filter(({ source }) => /from\("modules"\)\.select\("key, name/.test(source));
    expect(readers.length).toBeGreaterThan(0);
    expect(readers.filter(({ source }) => !source.includes("withAppNames(")).map(({ file }) => file)).toEqual([]);
  });
});
