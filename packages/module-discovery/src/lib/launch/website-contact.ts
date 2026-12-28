import { decodeEntities, linksIn, wellFormedLine, withoutHiddenBlocks, withoutTags } from "@cofounderai/core/ai/html-text";
import { isPublicWebsite, openPublicPage, type PageDeps } from "@cofounderai/core/ai/public-page";
import { isOrganisationMailbox } from "../campaigns/audience";
import { fetchRobotsRules, isPathAllowed } from "../website-onboarding/robots";

/**
 * DISC-LAUNCH-P0-01.2: the general mailbox a company publishes on its own website (info@,
 * sales@ ...), so a campaign has someone to write to. Deterministic: no model is asked.
 *
 * What is kept: an address in the page's own text or a mailto link, on the website's own
 * domain, that is an organisation's shared mailbox. A named person's address, or one on
 * another domain (a web designer's, a free mail account), is never taken.
 *
 * The page is untrusted: only addresses matching those rules and a short site name are read
 * from it. Its host must resolve to public addresses only, checked again on every redirect,
 * and robots.txt is respected.
 */
const TIMEOUT_MS = 6_000;
const USER_AGENT = "Mozilla/5.0 (compatible; CofounderAI-Onboarding/1.0)";

export { isPublicWebsite };
export type FetchedPage = { url: string; html: string };

export async function fetchPublicPage(url: string, deps: PageDeps = {}): Promise<FetchedPage | null> {
  try {
    const page = await openPublicPage(url, { headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml" }, timeoutMs: TIMEOUT_MS }, deps);
    if (page.status < 200 || page.status > 299 || !/html/i.test(page.contentType)) return null;
    return { url: page.url, html: page.text };
  } catch {
    return null;
  }
}

const bareHost = (host: string) => host.toLowerCase().replace(/^www\./, "");

const decode = (html: string) => decodeEntities(html).replace(/%40/g, "@");

/** Whether an address on `domain` belongs to the site at `host`: the same domain or one below
 * it, or the parent of a plain "shop." or "www." style name. Never the parent of anything
 * else, which may be a hosting platform (soap.myshopify.com) or a public suffix (co.uk). */
const SECTION = /^(www\d?|shop|store|blog|app|web|site|home|go|get|m|en|in|uk|us|eu)\./;
const ownDomain = (domain: string, host: string) => domain === host || domain.endsWith(`.${host}`) || (SECTION.test(host) && domain.includes(".") && host.replace(SECTION, "") === domain);

/** Which shared mailbox to prefer when a site publishes several. */
const PREFERRED = ["sales", "info", "contact", "hello", "enquiries", "enquiry", "inquiries", "inquiry", "office", "business"];

/** The best general mailbox in a page, or null. Pure. */
export function mailboxIn(html: string, siteUrl: string): string | null {
  let host: string;
  try {
    host = bareHost(new URL(siteUrl).hostname);
  } catch {
    return null;
  }
  const text = decode(withoutHiddenBlocks(html));
  const found = new Set<string>();
  for (const [match] of text.matchAll(/[a-z0-9](?:[a-z0-9._+-]{0,62}[a-z0-9])?@(?:[a-z0-9-]{1,63}\.){1,5}[a-z]{2,24}/gi)) {
    const email = match.toLowerCase();
    const domain = email.split("@")[1]!;
    if (!ownDomain(domain, host)) continue;
    if (isOrganisationMailbox(email)) found.add(email);
  }
  const rank = (email: string) => {
    const at = PREFERRED.indexOf(email.split("@")[0]!);
    return at < 0 ? PREFERRED.length : at;
  };
  return [...found].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))[0] ?? null;
}

/** The site's contact pages, from its own links, else the usual address. At most two. Pure. */
export function contactPagesOf(page: FetchedPage): string[] {
  const home = new URL(page.url);
  const links: string[] = [];
  for (const { href, label } of linksIn(page.html)) {
    if (!/contact|get[-\s]?in[-\s]?touch|reach[-\s]?us/i.test(`${href} ${withoutTags(label)}`)) continue;
    try {
      const url = new URL(href, home);
      if (!/^https?:$/.test(url.protocol) || bareHost(url.hostname) !== bareHost(home.hostname)) continue;
      url.hash = "";
      if (url.toString() !== page.url && !links.includes(url.toString())) links.push(url.toString());
    } catch {
      // Not an address; skip it.
    }
  }
  return links.length > 0 ? links.slice(0, 2) : [new URL("/contact", home).toString()];
}

/** What the site calls itself, or null: its declared site name, else its title's first part. Pure. */
export function siteNameOf(html: string): string | null {
  const meta = (html.match(/<meta\b[^<>]*>/gi) ?? []).find((tag) => /property=["']og:site_name["']/i.test(tag));
  const declared = meta ? /content=(["'])(.*?)\1/i.exec(meta)?.[2] : undefined;
  // Stopping at the next <title> keeps a page full of unclosed ones cheap to read.
  const title = /<title[^<>]*>((?:(?!<title)[\s\S]){0,1000}?)<\/title>/i.exec(html)?.[1]?.split(/\s[|–—-]\s|[|:]/)[0];
  for (const candidate of [declared, title]) {
    const name = wellFormedLine(withoutTags(decode(candidate ?? "")));
    if (name.length >= 2 && name.length <= 80 && !/^(home|welcome|index)$/i.test(name)) return name;
  }
  return null;
}

/** What a website calls itself, or null when it can't be read. */
export async function readSiteName(website: string, deps: PageDeps = {}): Promise<string | null> {
  if (!(await isPublicWebsite(website, deps))) return null;
  const { origin, pathname } = new URL(website);
  if (!isPathAllowed(await fetchRobotsRules(origin, { lookup: deps.lookup }), pathname || "/")) return null;
  const page = await fetchPublicPage(website, deps);
  return page ? siteNameOf(page.html) : null;
}

export type WebsiteContact = { mailbox: { email: string; foundOn: string } | null; siteName: string | null; reachable: boolean };

/** Reads a company's home page and, if need be, its contact pages for its general mailbox. */
export async function readWebsiteContact(website: string, deps: PageDeps = {}): Promise<WebsiteContact> {
  const nothing: WebsiteContact = { mailbox: null, siteName: null, reachable: false };
  if (!(await isPublicWebsite(website, deps))) return nothing;
  const robots = await fetchRobotsRules(new URL(website).origin, { lookup: deps.lookup });
  const allowed = (url: string) => isPathAllowed(robots, new URL(url).pathname || "/");
  if (!allowed(website)) return nothing;
  const home = await fetchPublicPage(website, deps);
  if (!home) return nothing;
  const siteName = siteNameOf(home.html);
  const onHome = mailboxIn(home.html, home.url);
  if (onHome) return { mailbox: { email: onHome, foundOn: home.url }, siteName, reachable: true };
  for (const url of contactPagesOf(home)) {
    if (!allowed(url)) continue;
    const page = await fetchPublicPage(url, deps);
    const email = page ? mailboxIn(page.html, page.url) : null;
    if (page && email) return { mailbox: { email, foundOn: page.url }, siteName, reachable: true };
  }
  return { mailbox: null, siteName, reachable: true };
}
