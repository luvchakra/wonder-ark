import { decodeEntities, linksIn, wellFormedLine, withoutHiddenBlocks, withoutTags } from "./html-text";
import { openPublicPage, type OpenedPage, type PageDeps } from "./public-page";

/**
 * A plain server-side fetch of one page, with every link preserved as an inline
 * "label [absolute-url]" annotation. module-discovery/lib/ai/research-website.ts tries
 * this first for any website-research step, ahead of a provider's own URL-retrieval tool
 * (provider-factory.ts#createUrlContextTools) -- see that file's own doc comment for why:
 * a provider's tool call paraphrases the page instead of returning it, which reliably
 * drops exactly the kind of per-product link this exists to find, and costs an LLM call
 * this skips on the common path. It also covers the case that used to be this function's
 * whole purpose -- some sites block a specific AI provider's crawler (its user-agent or IP
 * range, or a WAF/CDN challenge that only triggers for non-browser-like requests) while
 * serving an ordinary request fine, and there is no lever this app can pull to change
 * Gemini's/OpenAI's/Anthropic's own crawler behavior.
 *
 * Deliberately not a full HTML parser (no new dependency, per this repo's own "don't add
 * a dependency unless necessary") -- this strips markup down to plain text with regexes,
 * which is good enough input for a structuring prompt that's already tolerant of messy
 * text. It won't handle a page whose content only renders after client-side JavaScript
 * runs; callers should word their own error message for that case, same as they already
 * do for the provider-tool path.
 */
export async function fetchPageText(url: string, deps: PageDeps = {}): Promise<string> {
  let page: OpenedPage;
  try {
    page = await openPublicPage(
      url,
      {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        timeoutMs: 15_000,
      },
      deps,
    );
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Direct fetch of ${url} failed (${detail}).`);
  }

  if (page.status < 200 || page.status > 299) {
    throw new Error(`Direct fetch of ${url} returned HTTP ${page.status}.`);
  }
  if (page.contentType && !/html|xml|text\/plain/i.test(page.contentType)) {
    throw new Error(`Direct fetch of ${url} returned a file, not a web page.`);
  }

  const html = withoutHiddenBlocks(page.text);
  // Rewrites every anchor to "label [absolute-url]" *before* the tag-strip below discards
  // it -- a plain-text dump with every href thrown away is useless for
  // discover-products.ts's per-product page URLs (its whole point is finding each
  // product's own link). Resolved against the page's address so a relative href (the
  // overwhelmingly common case) still becomes a real, usable URL.
  let marked = "";
  let from = 0;
  for (const link of linksIn(html)) {
    marked += html.slice(from, link.start);
    from = link.end;
    let absolute: string | null = null;
    if (!/^(javascript|mailto|tel):/i.test(link.href)) {
      try {
        absolute = new URL(decodeEntities(link.href), page.url).toString();
      } catch {
        // Not an address: its label is kept as text.
      }
    }
    const label = withoutTags(link.label).replace(/\s+/g, " ").trim();
    marked += absolute === null ? link.label : label ? `${label} [${absolute}]` : ` ${absolute} `;
  }
  marked += html.slice(from);
  const text = wellFormedLine(decodeEntities(withoutTags(marked)));

  if (!text) {
    throw new Error(`Direct fetch of ${url} succeeded but the page had no extractable text (likely rendered by client-side JavaScript).`);
  }

  // Bounds the prompt this feeds into -- a structuring call needs the gist of the page,
  // not every byte of it, and an unbounded page could otherwise blow past the model's
  // context window on a large/JS-bundle-heavy site. Raised from the original 20000 to
  // give the now-inline "[url]" annotations room without crowding out the surrounding
  // product text that makes them identifiable. Tidied again: the cut can halve an emoji.
  return wellFormedLine(text.slice(0, 30000));
}
