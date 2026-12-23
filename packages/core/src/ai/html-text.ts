/**
 * DISC-LAUNCH-P0-01.1: small readers for a page nobody here wrote. Each does an amount of
 * work bounded by the page's length: a page of a million unclosed tags must not hold the
 * server, which is what `<a[\s\S]*?</a>`-style patterns allow. Pure.
 */

/** The page without its scripts, styles and comments. One that never closes runs to the end,
 * as it does in a browser. */
export function withoutHiddenBlocks(html: string): string {
  const open = /<(?:(script|style)(?=[\s/>])|!--)/gi;
  const lower = html.toLowerCase();
  let text = "";
  let from = 0;
  for (let match = open.exec(html); match; match = open.exec(html)) {
    text += `${html.slice(from, match.index)} `;
    const close = match[1] ? `</${match[1].toLowerCase()}` : "-->";
    const at = lower.indexOf(close, match.index + 4);
    const end = at < 0 ? -1 : lower.indexOf(">", at);
    if (end < 0) return text;
    from = open.lastIndex = end + 1;
  }
  return text + html.slice(from);
}

const MAX_TAG = 2_000;
const MAX_LABEL = 2_000;

/** Every link with an address, and its label as HTML. */
export function linksIn(html: string): { start: number; end: number; href: string; label: string }[] {
  const links: { start: number; end: number; href: string; label: string }[] = [];
  const open = /<a\s/gi;
  for (let match = open.exec(html); match; match = open.exec(html)) {
    const tagAndMore = html.slice(match.index, match.index + MAX_TAG);
    const tagEnd = tagAndMore.indexOf(">");
    if (tagEnd < 0) continue;
    const href = /\shref=["']([^"'#][^"']*)["']/i.exec(tagAndMore.slice(0, tagEnd))?.[1];
    if (!href) continue;
    const labelStart = match.index + tagEnd + 1;
    const after = html.slice(labelStart, labelStart + MAX_LABEL);
    const close = after.search(/<\/a\s*>/i);
    if (close < 0) continue;
    const end = html.indexOf(">", labelStart + close) + 1;
    links.push({ start: match.index, end, href, label: after.slice(0, close) });
    open.lastIndex = end;
  }
  return links;
}

/** Tags out, leaving a space. Stops at the next "<", so an unended tag costs nothing. */
export const withoutTags = (html: string): string => html.replace(/<[^<>]+>/g, " ");

const codePoint = (code: number): string => (code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : " ");

/** The entities pages use in text and addresses. `&amp;` last, so nothing is decoded twice. */
export function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d{1,8});/g, (_match, code: string) => codePoint(Number(code)))
    .replace(/&#x([0-9a-f]{1,6});/gi, (_match, code: string) => codePoint(parseInt(code, 16)))
    .replace(/&(?:quot|ldquo|rdquo);/gi, '"')
    .replace(/&(?:lsquo|rsquo|apos);/gi, "'")
    .replace(/&[mn]dash;/gi, "-")
    .replace(/&nbsp;/gi, " ")
    .replace(/&commat;/gi, "@")
    .replace(/&period;/gi, ".")
    .replace(/&amp;/gi, "&");
}

/** One line, without control characters or half a surrogate pair: an AI provider or the
 * database refuses text that has them. */
export function wellFormedLine(text: string): string {
  return text
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, " ")
    // eslint-disable-next-line no-control-regex
    .replace(/[\s\u0000-\u001f\u007f]+/g, " ")
    .trim();
}
