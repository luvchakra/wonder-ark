/**
 * BRAND-14: renaming the product in the admin portal must reach every place that says its
 * name. Two mistakes would leave the old name behind, and this reads the code for both:
 * writing the name out instead of calling `brandName()`, and calling it at module level,
 * where the answer is fixed when the file is first imported.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { DEFAULT_BRAND_NAME } from "../lib/brand";

const ROOT = join(__dirname, "../../../..");

/** Written with the default name on purpose; each is put through `withBrandName()`. */
const AUTHORED = new Set([
  "packages/core/src/lib/brand.ts",
  "packages/core/src/help/faq.ts",
  "packages/core/src/admin/platform-key-registry.ts",
  "packages/core/src/email/portal-emails.ts",
]);

const READS_BRAND = /^(brand|brandName|withBrandName|brandHex|brandTitle|brandTitleTemplate|brandDescription|brandThemeColor|brandMetadataIcons|brandManifestIcons)$/;

function sources(): string[] {
  return ["packages", "apps/web/app", "apps/web/components", "apps/web/lib"].flatMap((dir) =>
    readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
      .map((file) => `${dir}/${file}`)
      .filter((file) => /\.tsx?$/.test(file) && !/node_modules|\/generated\/|\.generated\.|\.test\.|\/test-support\/|\/\.next\//.test(file)),
  );
}

function problems(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: string[] = [];
  const at = (node: ts.Node) => `${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
  const visit = (node: ts.Node, inFunction: boolean) => {
    if (ts.isImportDeclaration(node)) return;
    const written = ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node);
    if (written && new RegExp(`\\b${DEFAULT_BRAND_NAME}\\b`).test(node.text)) found.push(`${at(node)} writes the name out`);
    if (!inFunction && ts.isCallExpression(node) && ts.isIdentifier(node.expression) && READS_BRAND.test(node.expression.text)) {
      found.push(`${at(node)} reads the brand at module level`);
    }
    ts.forEachChild(node, (child) => visit(child, inFunction || ts.isFunctionLike(node)));
  };
  visit(source, false);
  return found;
}

describe("the product's name always comes from the published branding", () => {
  it("is never written out, or read too early, anywhere in the app", () => {
    const files = sources().filter((file) => !AUTHORED.has(file));
    expect(files.length).toBeGreaterThan(500);
    const found = files.flatMap((file) => {
      const text = readFileSync(join(ROOT, file), "utf8");
      return /WonderArk|[bB]rand/.test(text) ? problems(file, text) : [];
    });
    expect(found).toEqual([]);
  });

  it.each([
    ["const a = 'Sign in to WonderArk';", 1],
    ["const a = () => <p>Powered by WonderArk</p>;", 1],
    ["const a = `Hi ${b}, WonderArk`;", 1],
    ["const a = `About ${brandName()}`;", 1],
    ["const a = () => `About ${brandName()}`;", 0],
    ["// WonderArk in a comment\nconst a = 1;", 0],
  ])("would catch %s", (text, count) => {
    expect(problems("x.tsx", text)).toHaveLength(count);
  });
});
