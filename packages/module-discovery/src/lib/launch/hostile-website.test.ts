/**
 * DISC-LAUNCH-P0-01.1/01.2/02.1: what a website can try on the server that reads it. The real
 * reader runs against a made-up internet: only `fetch`, DNS and the AI are stood in for.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dns = vi.hoisted(() => ({ hosts: {} as Record<string, string[]> }));
vi.mock("node:dns/promises", () => ({
  lookup: async (host: string) => {
    const found = dns.hosts[host];
    if (!found) throw new Error("ENOTFOUND");
    return found.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
  },
}));
const ai = vi.hoisted(() => ({ generateText: vi.fn() }));
vi.mock("ai", () => ({ generateText: ai.generateText }));

import { fetchPageText } from "@cofounderai/core/ai/fetch-page-text";
import { crawlWebsite } from "../ai/website-crawl";
import { isPathAllowed } from "../website-onboarding/robots";
import { contactPagesOf, mailboxIn, readSiteName, readWebsiteContact, siteNameOf } from "./website-contact";

type Page = string | (() => Response);
const PUBLIC = "93.184.216.34";
let opened: string[] = [];

/** Only these addresses exist. Redirects are followed as the platform's own fetch would. */
function internet(pages: Record<string, Page>) {
  const get = async (input: string | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input)).toString();
    opened.push(url);
    const page = pages[url];
    if (page === undefined) return new Response("missing", { status: 404 });
    const response = typeof page === "string" ? new Response(page, { headers: { "content-type": "text/html; charset=utf-8" } }) : page();
    const to = response.headers.get("location");
    return to && response.status < 400 && init?.redirect !== "manual" ? get(new URL(to, url), init) : response;
  };
  vi.stubGlobal("fetch", get);
}
const redirect = (to: string, status = 302) => () => new Response(null, { status, headers: { location: to } });
const crawl = (url: string) => crawlWebsite(url, {} as never, {}, "anthropic");
/** Attacks on the reader's time must cost it nothing noticeable. */
function quickly<T>(work: () => T, ms = 1_500): T {
  const started = performance.now();
  const result = work();
  expect(performance.now() - started).toBeLessThan(ms);
  return result;
}

beforeEach(() => {
  opened = [];
  dns.hosts = { "shop.test-site.com": [PUBLIC], "other.com": [PUBLIC], "inside.other.com": ["10.0.0.5"], "mixed.other.com": [PUBLIC, "127.0.0.1"], "six.other.com": ["::1"] };
  ai.generateText.mockReset().mockRejectedValue(new Error("no AI here"));
});
afterEach(() => vi.unstubAllGlobals());

describe("reaching the platform's own network", () => {
  const secret = "metadata-secret";
  it.each([
    ["the cloud metadata address", "http://169.254.169.254/latest/"],
    ["this machine", "http://127.0.0.1/"],
    ["a number that means this machine", "http://2130706433/"],
    ["IPv6 for this machine", "http://[::1]/"],
    ["a private IPv4 address written as IPv6", "http://[::ffff:10.0.0.5]/"],
    ["a public name for a private address", "http://inside.other.com/"],
    ["a name with one private address among its addresses", "http://mixed.other.com/"],
    ["a public name for a private IPv6 address", "http://six.other.com/"],
    ["another port", "http://other.com:6379/"],
  ])("never opens %s, asked for directly or by a redirect", async (_what, target) => {
    internet({ [new URL(target).toString()]: secret, "https://shop.test-site.com/": redirect(target) });
    for (const url of [target, "https://shop.test-site.com"]) {
      await expect(fetchPageText(url)).rejects.toThrow();
      await expect(crawl(url)).rejects.toThrow();
      expect(await readSiteName(url)).toBeNull();
      expect((await readWebsiteContact(url)).reachable).toBe(false);
    }
    expect(opened).not.toContain(new URL(target).toString());
  });

  it("does not let robots.txt redirect there either", async () => {
    internet({ "https://shop.test-site.com/": "Hello", "https://shop.test-site.com/robots.txt": redirect("http://169.254.169.254/robots.txt") });
    expect((await crawl("https://shop.test-site.com")).combinedFindings).toContain("Hello");
    expect(opened.some((url) => url.includes("169.254"))).toBe(false);
  });

  it("stops at an endless redirect", async () => {
    internet({ "https://shop.test-site.com/": redirect("https://shop.test-site.com/") });
    await expect(fetchPageText("https://shop.test-site.com")).rejects.toThrow();
    expect(opened.length).toBeLessThan(10);
  });

  it("still follows an ordinary redirect to another public site", async () => {
    internet({ "https://shop.test-site.com/": redirect("https://other.com/shop", 301), "https://other.com/shop": "We moved" });
    expect(await fetchPageText("https://shop.test-site.com")).toBe("We moved");
  });
});

describe("a crawl that goes wrong", () => {
  it("keeps what worked when other pages fail, and says which failed", async () => {
    internet({
      "https://shop.test-site.com/": `<a href="/about">About</a><a href="/pricing">Pricing</a><a href="/faq">FAQ</a> Soap for homes`,
      "https://shop.test-site.com/about": "Made by hand",
      "https://shop.test-site.com/pricing": () => new Response("no", { status: 500 }),
      "https://shop.test-site.com/faq": redirect("http://127.0.0.1/admin"),
    });
    const result = await crawl("https://shop.test-site.com");
    expect(result.pages.map((page) => [page.category, page.status])).toEqual([["home", "succeeded"], ["about", "succeeded"], ["pricing", "failed"], ["faq", "failed"]]);
    expect(result.combinedFindings).toContain("Made by hand");
  });

  it("fails, with no made-up findings, when the first page can't be read", async () => {
    for (const page of [() => new Response("", { status: 403 }), "<script>render()</script>", "   "] as Page[]) {
      internet({ "https://shop.test-site.com/": page });
      await expect(crawl("https://shop.test-site.com")).rejects.toThrow();
    }
  });

  it("does not take a picture or a file for a page", async () => {
    internet({ "https://shop.test-site.com/": () => new Response("\u0089PNG....", { headers: { "content-type": "image/png" } }) });
    await expect(fetchPageText("https://shop.test-site.com")).rejects.toThrow();
  });

  it("opens nothing the site's robots.txt closes, whatever the page links to", async () => {
    internet({
      "https://shop.test-site.com/robots.txt": "User-agent: *\nDisallow: /about",
      "https://shop.test-site.com/": `<a href="/about">About</a><a href="https://other.com/pricing">Pricing</a> Soap`,
      "https://shop.test-site.com/about": "closed",
      "https://other.com/pricing": "someone else's",
    });
    const { combinedFindings } = await crawl("https://shop.test-site.com");
    expect(combinedFindings).not.toMatch(/closed|someone else/);
    expect(opened).not.toContain("https://shop.test-site.com/about");
    expect(opened).not.toContain("https://other.com/pricing");
  });

  it("reads at most nine pages, however many are linked", async () => {
    const paths = ["about", "products", "services", "solutions", "industries", "use-cases", "pricing", "case-studies", "customers", "blog", "faq", "contact", "a", "b", "c", "d"];
    internet(Object.fromEntries([["https://shop.test-site.com/", paths.map((path) => `<a href="/${path}">x</a>`).join(" ")], ...paths.map((path) => [`https://shop.test-site.com/${path}`, "text"])]));
    expect((await crawl("https://shop.test-site.com")).pages).toHaveLength(9);
  });
});

describe("text that breaks what stores or reads it", () => {
  // A lone half of a surrogate pair, or a NUL, is refused by the AI provider or the database.
  const broken = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]|\u0000/;
  it("never passes on half an emoji or a NUL", async () => {
    const emoji = String.fromCodePoint(0x1f600);
    for (const page of [`Hi &#55357; &#xD83D; &#0; &#x0; \u0000 &#99999999; there`, `x${emoji.repeat(20_000)}`]) {
      internet({ "https://shop.test-site.com/": `<title>${page.slice(0, 60)}</title>${page}` });
      expect(await fetchPageText("https://shop.test-site.com")).not.toMatch(broken);
      expect((await readSiteName("https://shop.test-site.com")) ?? "").not.toMatch(broken);
    }
  });
  it("skips a name that is only markup, blank or endless", () => {
    for (const html of ["<title></title>", "<title>  </title>", `<title>${"a".repeat(500)}</title>`, `<meta property="og:site_name" content="">`, `<title><b></b></title>`]) expect(siteNameOf(html), html.slice(0, 40)).toBeNull();
  });
});

describe("whose address is taken", () => {
  it("never the hosting platform's, for a shop on the platform's own domain", () => {
    expect(mailboxIn("support@myshopify.com info@myshopify.com", "https://soap-shop.myshopify.com")).toBeNull();
    expect(mailboxIn("info@co.uk", "https://soap.co.uk")).toBeNull();
    expect(mailboxIn("info@soap.com", "https://shop.soap.com")).toBe("info@soap.com");
  });
  it("never a look-alike of the site's domain", () => {
    expect(mailboxIn("info@soap.com.evil.io info@evil-soap.com info@soap.co", "https://soap.com")).toBeNull();
  });
});

describe("pages built to hang the reader", () => {
  const many = (part: string) => part.repeat(Math.floor(1_400_000 / part.length));
  it.each([
    ["links that never close", many("<a href='/x'>")],
    ["tags that never end", many("<a ")],
    ["angle brackets only", many("<")],
    ["scripts that never close", many("<script>")],
    ["comments that never close", many("<!--")],
    ["titles that never close", many("<title>")],
    ["meta tags that never end", many("<meta ")],
    ["one tag of spaces", `<a ${many(" ")}`],
    ["almost addresses", many("a.")],
  ])("%s", async (_what, html) => {
    quickly(() => mailboxIn(html, "https://soap.com"));
    quickly(() => siteNameOf(html));
    quickly(() => contactPagesOf({ url: "https://soap.com/", html }));
    internet({ "https://shop.test-site.com/": html });
    const started = performance.now();
    await fetchPageText("https://shop.test-site.com").catch(() => null);
    expect(performance.now() - started).toBeLessThan(1_500);
  }, 60_000);

  it("a robots.txt rule full of wildcards", () => {
    const rules = { allow: [], disallow: [`/${"*a".repeat(30)}b`] };
    expect(quickly(() => isPathAllowed(rules, `/${"a".repeat(60)}`))).toBe(true);
    expect(isPathAllowed(rules, `/${"a".repeat(60)}b`)).toBe(false);
  }, 20_000);
});
