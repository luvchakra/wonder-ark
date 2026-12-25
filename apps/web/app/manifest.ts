import type { MetadataRoute } from "next";
import { brandName } from "@cofounderai/core/lib/brand";
import { loadBrand } from "@cofounderai/core/brand/load";
import { SITE_URL } from "@cofounderai/core/site";
import { brandDescription, brandManifestIcons, brandThemeColor, brandTitle } from "@cofounderai/core/brand/identity";

/** BRAND-06 -- the web app manifest (/manifest.webmanifest): install name, icons
 * (the brand board's light app icon) and the brand navy theme colour.
 *
 * BRAND-13 adds what the install banner relies on: an explicit `id` (the value browsers
 * already derived from `start_url`, so existing installs keep their identity), `scope`,
 * and the manifest listing itself in `related_applications`, which is what lets
 * `navigator.getInstalledRelatedApps()` in a browser tab report that the app is already
 * installed on this device. `prefer_related_applications` stays false: the web app is the
 * app. */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  await loadBrand();
  return {
    id: "/dashboard",
    name: brandTitle(),
    short_name: brandName(),
    description: brandDescription(),
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#FFFFFF",
    theme_color: brandThemeColor(),
    icons: brandManifestIcons(),
    related_applications: [{ platform: "webapp", url: new URL("/manifest.webmanifest", SITE_URL).href }],
    prefer_related_applications: false,
  };
}
