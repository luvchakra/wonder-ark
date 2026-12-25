import type { Metadata } from "next";
import { DEFAULT_BRAND, brand, brandName } from "../lib/brand";
import { BRAND_ICON } from "./generated/assets";
import { loadBrand } from "./load";

/**
 * BRAND-02 / BRAND-06 / BRAND-07 (docs/plan/16-BRANDING-BACKLOG.md), run-time since
 * BRAND-14 -- the identity for browser metadata and the web app manifest. Server-only.
 * Colours for places CSS can't reach are in brand/hex.ts.
 */

/** Canonical platform title (§17): "WonderArk — Business in One Place". */
export const brandTitle = () => `${brandName()} — ${brand().tagline}`;

/** "{Page} | WonderArk" (§17), for Next's title template. */
export const brandTitleTemplate = () => `%s | ${brandName()}`;

export const brandDescription = () =>
  brand().description ??
  `${brandName()} runs your whole business in one place — customer discovery, inventory, field service, CRM and finance on one login.`;

/** Browser / OS theme colour (§17). */
export const brandThemeColor = () => brand().secondaryColor;

/** BRAND-07: "CRM | WonderArk" for a module's layout. Absolute, with the template
 * re-declared: a plain title there would stop the root template from reaching the pages
 * below. */
export const moduleMetadata = (title: string) => async (): Promise<Metadata> => {
  await loadBrand();
  return { title: { absolute: `${title} | ${brandName()}`, template: brandTitleTemplate() } };
};

type Icon = { url: string; type: string; sizes?: string };

/** The uploaded icon, or every built-in favicon size (§15) plus the Apple touch icon. */
export function brandMetadataIcons(): { icon: Icon[]; apple: Icon[] } {
  const { iconUrl } = brand();
  if (iconUrl) return { icon: [{ url: iconUrl, type: "image/png" }], apple: [{ url: iconUrl, type: "image/png" }] };
  return {
    icon: [
      { url: BRAND_ICON.favicon16, sizes: "16x16", type: "image/png" },
      { url: BRAND_ICON.favicon32, sizes: "32x32", type: "image/png" },
      { url: BRAND_ICON.favicon48, sizes: "48x48", type: "image/png" },
      { url: BRAND_ICON.favicon64, sizes: "64x64", type: "image/png" },
    ],
    apple: [{ url: BRAND_ICON.appleIcon, sizes: "180x180", type: "image/png" }],
  };
}

/** The web app manifest's icons (§16). No maskable variant: the built-in icon is a finished
 * rounded tile. An uploaded icon is exactly 512x512 (admin/brand-image.ts). */
export function brandManifestIcons() {
  const { iconUrl } = brand();
  return iconUrl
    ? [{ src: iconUrl, sizes: "512x512", type: "image/png", purpose: "any" as const }]
    : [
        { src: BRAND_ICON.icon192, sizes: "192x192", type: "image/png", purpose: "any" as const },
        { src: BRAND_ICON.icon512, sizes: "512x512", type: "image/png", purpose: "any" as const },
      ];
}

/** True while the built-in artwork, which has the default name and tagline drawn in it, still fits. */
export const usesBuiltInIdentity = () => 
  brandName() === DEFAULT_BRAND.name && brand().tagline === DEFAULT_BRAND.tagline && !brand().logoUrl && !brand().logoDarkUrl;
