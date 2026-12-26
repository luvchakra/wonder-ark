/**
 * BRAND-14: the platform's identity, read at run time. A platform admin sets it on
 * Platform admin → Branding; everything that shows the product's name, logo, colours or
 * contact details asks this file, so publishing there changes every screen, email, export
 * and prompt without a deploy.
 *
 * Works the same in Server Components, Client Components and server-only code:
 * - on the server the current brand is kept per process and refreshed from the database by
 *   `loadBrand()` (brand/load.ts);
 * - in the browser it is what the root layout wrote into the page (`BrandScript`).
 *
 * So call these while rendering or building a message, never at module level: a value read
 * when a file is first imported never changes again (brand/brand-usage.test.ts checks it).
 */

/** The name used until a platform admin publishes one, and the word the written guides,
 * FAQ and legal pages are authored with (see `withBrandName`). */
export const DEFAULT_BRAND_NAME = "WonderArk";

export type Brand = {
  name: string;
  tagline: string;
  /** Used by search results and link previews; null describes the default modules. */
  description: string | null;
  /** The legal entity named in the Terms and Privacy pages; null uses the name. */
  companyName: string | null;
  /** Uploaded pictures; null uses the built-in artwork (or the name as text). */
  logoUrl: string | null;
  logoDarkUrl: string | null;
  iconUrl: string | null;
  /** Buttons and links; the menu and headings; highlights. 6-digit hex. */
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  emailFromName: string | null;
  supportEmail: string;
  supportUrl: string | null;
  footerText: string | null;
};

export const DEFAULT_BRAND: Brand = {
  name: process.env.NEXT_PUBLIC_BRAND_NAME || DEFAULT_BRAND_NAME,
  tagline: "Business in One Place",
  description: null,
  companyName: null,
  logoUrl: null,
  logoDarkUrl: null,
  iconUrl: null,
  primaryColor: "#0067D9",
  secondaryColor: "#0B1F3B",
  accentColor: "#007BFF",
  emailFromName: null,
  supportEmail: "connect@wonderapps.biz",
  supportUrl: null,
  footerText: null,
};

/** One slot per process or page: the server bundles this file more than once. */
const SLOT = "__platformBrand";
type Holder = { [SLOT]?: Brand };

export function brand(): Brand {
  return (globalThis as Holder)[SLOT] ?? DEFAULT_BRAND;
}

export function setBrand(next: Brand | undefined): void {
  (globalThis as Holder)[SLOT] = next;
}

/** The inline script that hands the page's brand to the browser, before any other code. */
export function brandScript(current: Brand): string {
  // "<" is escaped so no published text can close the script tag.
  return `globalThis.${SLOT}=${JSON.stringify(current).replace(/</g, "\\u003c")}`;
}

export function brandName(): string {
  return brand().name;
}

/** Puts the current name into text written with the default one (guides, FAQ, key help). */
export function withBrandName(text: string): string {
  const name = brandName();
  return name === DEFAULT_BRAND_NAME ? text : text.replace(/\bWonderArk\b/g, () => name);
}

/** "WonderArk" -> ["Wonder", "Ark"], for the two-colour name; one part when it isn't
 * two joined words. */
export function wordmarkParts(name: string): [string, string] {
  const [, first = "", last = ""] = name.match(/^(.+?)\s?([A-Z][a-z]+)$/) ?? [];
  return first ? [name.slice(0, name.length - last.length), last] : [name, ""];
}
