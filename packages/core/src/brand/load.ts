import { unstable_cache } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { DEFAULT_BRAND, brand, setBrand, type Brand } from "../lib/brand";

/**
 * BRAND-14: brings the published brand (`platform.branding`) into this server process.
 * Server-only. Reads with the service role because everyone sees the brand, signed in or
 * not; only the display fields below are read, never a draft or who published it.
 *
 * The read sits in Next's shared cache under one tag, which publishing clears, so every
 * server and every prerendered page picks up a change straight away. The brand is
 * decoration: if it can't be read, the last known one stays and the page still renders.
 */
export const BRAND_CACHE_TAG = "platform-brand";
/** Matches the public pages' own revalidation, so this doesn't shorten it. */
const CACHE_SECONDS = 3600;
const RECHECK_MS = 5_000;
const READ_TIMEOUT_MS = 3_000;

export type BrandRow = {
  platform_name: string;
  tagline: string | null;
  meta_description: string | null;
  company_name: string | null;
  logo_url: string | null;
  logo_dark_url: string | null;
  favicon_url: string | null;
  primary_color: string;
  secondary_color: string | null;
  accent_color: string | null;
  email_from_name: string | null;
  support_email: string | null;
  support_url: string | null;
  footer_text: string | null;
};

const COLUMNS =
  "platform_name, tagline, meta_description, company_name, logo_url, logo_dark_url, favicon_url, primary_color, secondary_color, accent_color, email_from_name, support_email, support_url, footer_text";

export function brandFromRow(row: BrandRow): Brand {
  return {
    name: row.platform_name,
    tagline: row.tagline ?? DEFAULT_BRAND.tagline,
    description: row.meta_description,
    companyName: row.company_name,
    logoUrl: row.logo_url,
    logoDarkUrl: row.logo_dark_url,
    iconUrl: row.favicon_url,
    primaryColor: row.primary_color,
    secondaryColor: row.secondary_color ?? DEFAULT_BRAND.secondaryColor,
    accentColor: row.accent_color ?? DEFAULT_BRAND.accentColor,
    emailFromName: row.email_from_name,
    supportEmail: row.support_email ?? DEFAULT_BRAND.supportEmail,
    supportUrl: row.support_url,
    footerText: row.footer_text,
  };
}

/** Throws when it can't be read, so a failure is never cached as an answer. */
async function readPublished(): Promise<Brand> {
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
    db: { schema: "platform" },
  });
  const { data, error } = await client.from("branding").select(COLUMNS).eq("id", true).abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS)).single();
  if (error) throw new Error(error.message);
  return brandFromRow(data as BrandRow);
}

// Keyed by build: a build starts with the previous one's cache on disk, and would prerender
// every page with whatever name that held.
const readCached = unstable_cache(readPublished, [BRAND_CACHE_TAG, process.env.WONDERARK_BUILT_AT ?? ""], { tags: [BRAND_CACHE_TAG], revalidate: CACHE_SECONDS });

let checkedAt = 0;

async function refresh(read: () => Promise<Brand>): Promise<Brand> {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.NEXT_PUBLIC_SUPABASE_URL) return brand();
  try {
    setBrand(await read());
  } catch (error) {
    console.warn(`[brand] could not read the published branding (${error instanceof Error ? error.message : "unknown"}); keeping the current one.`);
  }
  checkedAt = Date.now();
  return brand();
}

/** The published brand, current as of this call. Pages that are prerendered, and the root
 * layout, await this before they render. */
export function loadBrand(): Promise<Brand> {
  return refresh(readCached);
}

/** Straight from the database: at start-up, and right after publishing. */
export function loadBrandUncached(): Promise<Brand> {
  return refresh(readPublished);
}

/** As `loadBrand`, unless this process checked in the last few seconds. Cheap enough to
 * sit in front of anything that is about to use the name. */
export async function ensureBrand(): Promise<void> {
  if (Date.now() - checkedAt > RECHECK_MS) await loadBrand();
}
