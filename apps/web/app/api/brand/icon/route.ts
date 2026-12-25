import { NextResponse } from "next/server";
import { BRAND_ICON } from "@cofounderai/core/brand/generated/assets";
import { loadBrand } from "@cofounderai/core/brand/load";

/** BRAND-14: what /favicon.ico answers with (next.config.ts), for browsers and tools that
 * ask for it without reading the page: the published icon, or the built-in one. */
export async function GET(request: Request) {
  const { iconUrl } = await loadBrand();
  return NextResponse.redirect(new URL(iconUrl ?? BRAND_ICON.favicon48, request.url), {
    status: 307,
    headers: { "Cache-Control": "public, max-age=300" },
  });
}
