import { resolveSafeHost, type HostLookup } from "@cofounderai/core/email/host-guard";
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
const MAX_REDIRECTS = 3;
const MAX_BYTES = 1_500_000;
const USER_AGENT = "Mozilla/5.0 (compatible; CofounderAI-Onboarding/1.0)";

export type PageDeps = { lookup?: HostLookup; fetch?: typeof fetch };
export type FetchedPage = { url: string; html: string };

/** Whether this server may open the address: a normal web port on a public host. */
export async function isPublicWebsite(url: string, deps: PageDeps = {}): Promise<boolean> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.port || parsed.username || parsed.password) return false;
  // The port argument only satisfies the shared guard; the host check is what is used.
  return (await resolveSafeHost(parsed.hostname, 465, [465], deps.lookup)).ok;
}

export async function fetchPublicPage(url: string, deps: PageDeps = {}): Promise<FetchedPage | null> {
  const get = deps.fetch ?? fetch;
  let current = url;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      if (!(await isPublicWebsite(current, deps))) return null;
      const response = await get(current, {
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml" },
      });
      const location = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
      if (location) {
        current = new URL(location, current).toString();
        continue;
      }
      if (!response.ok || !/html/i.test(response.headers.get("content-type") ?? "")) return null;
      return { url: current, html: (await response.text()).slice(0, MAX_BYTES) };
    }
  } catch {
    return null;
  }
  return null;
}

const bareHost = (host: string) => host.toLowerCase().replace(/^www\./, "");

function decode(html: string): string {
  return html
    .replace(/&#(\d{1,6});/g, (_m, code: string) => String.fromCodePoint(Math.min(Number(code), 0x10ffff)))
    .replace(/&#x([0-9a-f]{1,5});/gi, (_m, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&commat;/gi, "@")
    .replace(/&period;/gi, ".")
    .replace(/&amp;/gi, "&")
    .replace(/%40/g, "@");
}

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
  const text = decode(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<!--[\s\S]*?-->/g, " "));
  const found = new Set<string>();
  for (const [match] of text.matchAll(/[a-z0-9](?:[a-z0-9._+-]{0,62}[a-z0-9])?@(?:[a-z0-9-]{1,63}\.){1,5}[a-z]{2,24}/gi)) {
    const email = match.toLowerCase();
    const domain = email.split("@")[1]!;
    if (domain !== host && !host.endsWith(`.${domain}`) && !domain.endsWith(`.${host}`)) continue;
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
  for (const [, href, label] of page.html.matchAll(/<a\b[^>]*?href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    if (!/contact|get[-\s]?in[-\s]?touch|reach[-\s]?us/i.test(`${href} ${label!.replace(/<[^>]+>/g, " ")}`)) continue;
    try {
      const url = new URL(href!, home);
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
  const meta = (html.match(/<meta\b[^>]*>/gi) ?? []).find((tag) => /property=["']og:site_name["']/i.test(tag));
  const declared = meta ? /content=(["'])(.*?)\1/i.exec(meta)?.[2] : undefined;
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.split(/\s[|–—-]\s|[|:]/)[0];
  for (const candidate of [declared, title]) {
    const name = decode(candidate ?? "").replace(/<[^>]*>/g, " ").replace(/[\s\u0000-\u001f]+/g, " ").trim();
    if (name.length >= 2 && name.length <= 80 && !/^(home|welcome|index)$/i.test(name)) return name;
  }
  return null;
}

/** What a website calls itself, or null when it can't be read. */
export async function readSiteName(website: string, deps: PageDeps = {}): Promise<string | null> {
  if (!(await isPublicWebsite(website, deps))) return null;
  const { origin, pathname } = new URL(website);
  if (!isPathAllowed(await fetchRobotsRules(origin), pathname || "/")) return null;
  const page = await fetchPublicPage(website, deps);
  return page ? siteNameOf(page.html) : null;
}

export type WebsiteContact = { mailbox: { email: string; foundOn: string } | null; siteName: string | null; reachable: boolean };

/** Reads a company's home page and, if need be, its contact pages for its general mailbox. */
export async function readWebsiteContact(website: string, deps: PageDeps = {}): Promise<WebsiteContact> {
  const nothing: WebsiteContact = { mailbox: null, siteName: null, reachable: false };
  if (!(await isPublicWebsite(website, deps))) return nothing;
  const robots = await fetchRobotsRules(new URL(website).origin);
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
