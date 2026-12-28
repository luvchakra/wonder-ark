import { describe, expect, it } from "vitest";
import { editorHtml, editorText, type EditorNode } from "./rich-text";

/** DISC-CAMP-P0-03.5: the editor's page, read back as stored text. */
const t = (textContent: string): EditorNode => ({ nodeType: 3, nodeName: "#text", textContent, childNodes: [] });
const e = (nodeName: string, ...childNodes: EditorNode[]): EditorNode => ({ nodeType: 1, nodeName, textContent: null, childNodes });

describe("the email editor's text", () => {
  it("opens with bold, bullets and line breaks, and everything else as text", () => {
    expect(editorHtml("Hi **you** & <b>me</b>\n\n- one\n- two\n\n{{sender_name}}\n{{business_name}}")).toBe(
      "<div>Hi <strong>you</strong> &amp; &lt;b&gt;me&lt;/b&gt;</div><ul><li>one</li><li>two</li></ul><div>{{sender_name}}<br>{{business_name}}</div>",
    );
  });

  it("reads paragraphs, bullets and bold back", () => {
    const root = e(
      "DIV",
      e("P", t("When a crew "), e("B", t("heads out ")), t("early:")),
      e("UL", e("LI", t("stock "), e("STRONG", t("moves"))), e("LI", t("bills\u00a0follow"))),
      e("P", t("{{sender_name}}"), e("BR"), t("{{business_name}}")),
    );
    expect(editorText(root)).toBe("When a crew **heads out** early:\n\n- stock **moves**\n- bills follow\n\n{{sender_name}}\n{{business_name}}");
  });

  it("drops empty paragraphs and any other markup, and joins bold typed in pieces", () => {
    const styled: EditorNode = { ...e("SPAN", t("b")), style: { fontWeight: "700" } };
    const root = e("DIV", t("first line"), e("DIV", e("BR")), e("DIV", e("A", t("link")), t(" "), e("B", t("a")), styled), e("P", e("B", t("  "))));
    expect(editorText(root)).toBe("first line\n\nlink **ab**");
  });

  it("is empty when the editor is", () => {
    expect(editorText(e("DIV", e("P", e("BR"))))).toBe("");
  });
});
