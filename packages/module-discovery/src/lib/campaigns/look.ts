import { createHash } from "node:crypto";
import { brandImageProblem } from "@cofounderai/core/admin/brand-image";
import { createClient } from "../../db/server";
import { authoriseCampaigns } from "./campaigns";
import { getProduct, getWorkspace } from "../tenancy/queries";

/**
 * DISC-CAMP-P0-03.5: each offering's own logo and colour in its campaign emails (owner,
 * 2026-12-28). The logo is the offering's, else the business's; with neither, the email
 * shows the name as text, as before. The picture travels inside the message, so no mail
 * app asks to "show images" (EMAIL-BRAND-02), and a logo that can't be read never stops an
 * email.
 */
export const LOGO_CID = "offering-logo";
const BUCKET = "business-logos";
/** A logo is sent with every email, so it stays small. The form makes it far smaller. */
const MAX_EMAIL_LOGO_BYTES = 200 * 1024;
const TIMEOUT_MS = 4_000;

type InlineImage = { cid: string; filename: string; contentType: string; content: Buffer };
export type EmailLook = {
  color: string | null;
  /** The logo as it is sent, and its address for showing it on a page. Null: the name as text. */
  logo: { url: string; image: InlineImage } | null;
};

/** PNG and JPEG are what every mail app shows; an SVG or WebP business logo is left out. */
function pictureType(bytes: Buffer): "image/png" | "image/jpeg" | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

/** Only this business's own folder in our storage is ever fetched: the address is a stored
 * value a member can write. */
async function readLogo(url: string, businessId: string): Promise<EmailLook["logo"]> {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const folder = `${base}/storage/v1/object/public/${BUCKET}/${businessId}/`;
  if (!base || !url.startsWith(folder) || !/^[\w.-]+$/.test(url.slice(folder.length))) return null;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "error" });
    if (!response.ok) return null;
    const content = Buffer.from(await response.arrayBuffer());
    const contentType = content.length > MAX_EMAIL_LOGO_BYTES ? null : pictureType(content);
    if (!contentType) return null;
    return { url, image: { cid: LOGO_CID, filename: contentType === "image/png" ? "logo.png" : "logo.jpg", contentType, content } };
  } catch {
    return null;
  }
}

export async function emailLook(
  product: { email_logo_url?: string | null; email_color?: string | null },
  business: { id: string; logo_url?: string | null },
): Promise<EmailLook> {
  const color = product.email_color ?? null;
  for (const url of [product.email_logo_url, business.logo_url]) {
    const logo = url ? await readLogo(url, business.id) : null;
    if (logo) return { color, logo };
  }
  return { color, logo: null };
}

/** What `renderEmailHtml` and `sendViaSmtp` take for a look. */
export const lookForHtml = (look: EmailLook) => ({ logoCid: look.logo ? LOGO_CID : null, color: look.color });
export const lookImages = (look: EmailLook) => (look.logo ? { inlineImages: [look.logo.image] } : {});

export type SaveLookOutcome = { status: "saved" } | { status: "refused"; message: string };

/** Saves the colour, and a new logo or none. The browser has already made the picture a
 * small PNG; this checks that it did. */
export async function saveEmailLook(
  workspaceId: string,
  input: { color: string; logo: Buffer | null; removeLogo: boolean },
): Promise<SaveLookOutcome> {
  const businessId = await authoriseCampaigns(workspaceId);
  const workspace = await getWorkspace(workspaceId);
  const product = workspace ? await getProduct(workspace.product_id) : null;
  if (!product || product.business_id !== businessId) throw new Error("Offering not found.");

  const color = input.color.trim().toLowerCase();
  if (color && !/^#[0-9a-f]{6}$/.test(color)) return { status: "refused", message: "That colour couldn't be read. Pick it again." };
  const patch: { email_color: string | null; email_logo_url?: string | null } = { email_color: color || null };
  const supabase = await createClient();
  if (input.logo) {
    const problem = input.logo.length > MAX_EMAIL_LOGO_BYTES ? "That picture is too detailed for an email. Try a simpler logo." : brandImageProblem("logo", input.logo);
    if (problem) return { status: "refused", message: problem };
    // Named by content: a new picture gets a new address, and an old email keeps its own.
    const path = `${businessId}/offering-${product.id}-${createHash("sha256").update(input.logo).digest("hex").slice(0, 16)}.png`;
    const storage = supabase.storage.from(BUCKET);
    const { error } = await storage.upload(path, input.logo, { contentType: "image/png", upsert: true });
    if (error) {
      console.error("An offering's logo could not be saved:", error.message);
      return { status: "refused", message: "The logo couldn't be saved. Please try again." };
    }
    patch.email_logo_url = storage.getPublicUrl(path).data.publicUrl;
  } else if (input.removeLogo) {
    patch.email_logo_url = null;
  }
  const { data, error } = await supabase.from("products").update(patch).eq("id", product.id).select("id");
  if (error) throw error;
  return (data ?? []).length === 1 ? { status: "saved" } : { status: "refused", message: "The logo and colour couldn't be saved. Please try again." };
}
