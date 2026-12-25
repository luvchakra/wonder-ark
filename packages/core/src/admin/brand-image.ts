import { createHash } from "node:crypto";
import { createAdminClient } from "../db/admin";
import { requireSuperadmin } from "../rbac/platform-admin";

/**
 * BRAND-14: stores a logo or icon for Platform admin → Branding and returns its address.
 * Uploading shows nothing to anybody: the address goes into the draft, and the picture is
 * used once that draft is published. The browser has already turned whatever was picked
 * into a PNG of the right size (image-field.tsx); this checks that it did.
 */
export const BRAND_IMAGE_KINDS = ["logo", "logo-dark", "icon"] as const;
export type BrandImageKind = (typeof BRAND_IMAGE_KINDS)[number];

export const BRAND_BUCKET = "platform-brand";
/** The bucket's own limit (20261225200000_platform_branding_everywhere.sql). */
const MAX_BYTES = 1024 * 1024;
export const ICON_SIZE = 512;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** What is wrong with an uploaded picture, in the page's words, or null. */
export function brandImageProblem(kind: BrandImageKind, bytes: Buffer): string | null {
  if (bytes.length > MAX_BYTES) return "That picture is larger than 1 MB. Try a simpler or smaller one.";
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE) || bytes.toString("latin1", 12, 16) !== "IHDR") {
    return "That file couldn't be read as a picture.";
  }
  const [width, height] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  if (kind === "icon" ? width !== ICON_SIZE || height !== ICON_SIZE : width < 1 || height < 1 || width > 2000 || height > 2000) {
    return "That picture has the wrong size.";
  }
  return null;
}

export async function uploadBrandImage(kind: BrandImageKind, bytes: Buffer): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  await requireSuperadmin();
  const problem = brandImageProblem(kind, bytes);
  if (problem) return { ok: false, error: problem };

  // Named by content: a new picture gets a new address, so no browser shows a stale one.
  const path = `${kind}-${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}.png`;
  const storage = createAdminClient().storage.from(BRAND_BUCKET);
  const { error } = await storage.upload(path, bytes, { contentType: "image/png", upsert: true, cacheControl: "31536000" });
  if (error) {
    console.error("[branding] upload failed", error.message);
    return { ok: false, error: "The picture couldn't be saved. Please try again." };
  }
  return { ok: true, url: storage.getPublicUrl(path).data.publicUrl };
}
