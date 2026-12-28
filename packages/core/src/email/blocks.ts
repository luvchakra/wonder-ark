/**
 * The small formatting an email body can carry, stored as text: `**bold**`, lines starting
 * with "- " as bullet points, blank lines between paragraphs (DISC-CAMP-P0-03.5). One
 * parser, so what is sent, what the preview shows and what the editor opens with agree.
 * Pure, and safe for the browser.
 */
export type Inline = { text: string; bold: boolean };
export type Block = { kind: "paragraph" | "bullets"; lines: Inline[][] };

const BULLET = /^(?:[-•]|\*(?!\*))\s+/;

/** One line ending everywhere: a text saved from a form has Windows line endings, which
 * hid its blank lines and ran the whole email into one paragraph (DISC-CAMP-P0-03.3). */
export const unixLines = (body: string) => body.replace(/\r\n?/g, "\n");

export function inlineParts(line: string): Inline[] {
  return line
    .split(/(\*\*.+?\*\*)/g)
    .filter(Boolean)
    .map((part) => {
      const bold = /^\*\*(.+)\*\*$/.exec(part);
      return bold ? { text: bold[1]!, bold: true } : { text: part, bold: false };
    });
}

/** Blank lines separate paragraphs, a line break inside one is kept (a signature's lines),
 * and lines starting with "- " become a list. */
export function emailBlocks(body: string): Block[] {
  const blocks: Block[] = [];
  for (const chunk of unixLines(body).split(/\n[^\S\n]*\n\s*/)) {
    const lines = chunk.split("\n").map((line) => line.trim()).filter(Boolean);
    for (let at = 0; at < lines.length; ) {
      const bullets = BULLET.test(lines[at]!);
      let end = at;
      while (end < lines.length && BULLET.test(lines[end]!) === bullets) end += 1;
      blocks.push({ kind: bullets ? "bullets" : "paragraph", lines: lines.slice(at, end).map((line) => inlineParts(bullets ? line.replace(BULLET, "") : line)) });
      at = end;
    }
  }
  return blocks;
}

/** Removes marks that would show as stray characters: an unclosed `**` and `#` headings. */
export function tidyFormatting(body: string): string {
  return unixLines(body)
    .split("\n")
    .map((line) => {
      const plain = line.replace(/^\s*#{1,6}\s+/, "");
      return (plain.match(/\*\*/g) ?? []).length % 2 === 1 ? plain.replaceAll("**", "") : plain;
    })
    .join("\n");
}
