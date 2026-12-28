import { emailBlocks } from "@cofounderai/core/email/blocks";

/** DISC-CAMP-P0-03.5: the email editor's text, to and from the stored form. Pure. */

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Stored text as the editor's markup. Paragraphs are `div`s, because
 * Chrome puts a new list inside the paragraph it was, and a `p` can't hold one. Everything but bold, bullets and line breaks is escaped. */
export function editorHtml(body: string): string {
  const inline = (line: { text: string; bold: boolean }[]) => line.map(({ text, bold }) => (bold ? `<strong>${escape(text)}</strong>` : escape(text))).join("");
  return emailBlocks(body)
    .map(({ kind, lines }) => (kind === "bullets" ? `<ul>${lines.map((line) => `<li>${inline(line)}</li>`).join("")}</ul>` : `<div>${lines.map(inline).join("<br>")}</div>`))
    .join("");
}

/** The parts of a page's node this reads, so it can be tested without a browser. */
export type EditorNode = {
  nodeType: number;
  nodeName: string;
  textContent: string | null;
  childNodes: ArrayLike<EditorNode>;
  style?: { fontWeight?: string };
};

const BLOCKS = new Set(["P", "DIV", "UL", "OL", "LI", "H1", "H2", "H3", "BLOCKQUOTE"]);
const isBold = (node: EditorNode) => node.nodeName === "B" || node.nodeName === "STRONG" || /^(bold|[6-9]00)$/.test(node.style?.fontWeight ?? "");

type Run = { text: string; bold: boolean };

/** One line's runs as stored text. Marks hug the words: "** a**" would not read as bold. */
function lineText(runs: Run[]): string {
  const joined: Run[] = [];
  for (const run of runs) {
    const last = joined.at(-1);
    if (last && last.bold === run.bold) last.text += run.text;
    else joined.push({ ...run });
  }
  return joined
    .map(({ text, bold }) => {
      const words = text.trim();
      if (!bold || !words) return text;
      const at = text.indexOf(words);
      return `${text.slice(0, at)}**${words}**${text.slice(at + words.length)}`;
    })
    .join("")
    .replace(/[^\S\n]+/g, " ")
    .trim();
}

/** What the editor shows, as stored text: paragraphs apart, bullets as "- ", bold as `**`. */
export function editorText(root: EditorNode): string {
  const blocks: { bullet: boolean; lines: string[] }[] = [];
  let runs: Run[] = [];
  let lines: string[] = [];
  const endLine = () => {
    lines.push(lineText(runs));
    runs = [];
  };
  const endBlock = (bullet: boolean) => {
    endLine();
    const kept = lines.filter(Boolean);
    lines = [];
    if (kept.length === 0) return;
    const last = blocks.at(-1);
    if (!bullet) blocks.push({ bullet, lines: kept });
    else if (last?.bullet) last.lines.push(`- ${kept.join(" ")}`);
    else blocks.push({ bullet, lines: [`- ${kept.join(" ")}`] });
  };
  const walk = (node: EditorNode, bold: boolean, bullet: boolean) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) {
        const parts = (child.textContent ?? "").replace(/\u00a0/g, " ").split("\n");
        parts.forEach((text, at) => {
          if (at > 0) endLine();
          if (text) runs.push({ text, bold });
        });
      } else if (child.nodeName === "BR") endLine();
      else if (BLOCKS.has(child.nodeName)) {
        const inside = child.nodeName === "LI";
        endBlock(bullet);
        walk(child, bold || isBold(child), inside);
        endBlock(inside);
      } else if (child.nodeType === 1) walk(child, bold || isBold(child), bullet);
    }
  };
  walk(root, false, false);
  endBlock(false);
  return blocks.map((block) => block.lines.join("\n")).join("\n\n");
}
