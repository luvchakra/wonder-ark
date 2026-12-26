import { brand } from "@cofounderai/core/lib/brand";

/**
 * The facts the public legal pages, the pricing page and the marketing footer share. One
 * place, so the contact address on the Privacy Policy can never disagree with the one in
 * the footer.
 *
 * `LEGAL_LAST_UPDATED` is the date shown on /terms and /privacy -- change it whenever the
 * wording of either document changes (lib/legal-content.ts), and nowhere else.
 */
/** Set on Platform admin → Branding (BRAND-14). */
export const contactEmail = () => brand().supportEmail;
export const WEBSITE_HOST = "ark.WonderApps.biz";
export const WEBSITE_URL = "https://ark.wonderapps.biz";
export const LEGAL_LAST_UPDATED = "26 December 2026";
