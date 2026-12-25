import { brandPicture } from "../brand/picture";
import { brand, brandName } from "../lib/brand";
import { escapeHtml, wordmarkHtml } from "./render";

/**
 * BRAND-14: puts the uploaded logo in a platform email's header. The picture travels inside
 * the message (`cid:`), never as a web address, so a mail app has nothing to fetch and
 * shows no "show images" warning (EMAIL-BRAND-02). No logo, or one that can't be read right
 * now: the email keeps the name as text, and still goes.
 */
const CID = "brand-logo";
type InlineImage = { cid: string; filename: string; contentType: string; content: Buffer };

export async function withLogo<T extends { html: string }>(email: T): Promise<T & { inlineImages?: InlineImage[] }> {
  const { logoUrl } = brand();
  const text = wordmarkHtml(brandName());
  // Absent from a business's own mail to its customers, which never carries our logo.
  if (!logoUrl || !email.html.includes(text)) return email;
  const content = await brandPicture(logoUrl);
  if (!content) return email;
  const picture = `<img src="cid:${CID}" alt="${escapeHtml(brandName())}" height="40" style="display:block;height:40px;width:auto;max-width:240px;border:0;">`;
  return {
    ...email,
    html: email.html.replace(text, () => picture),
    inlineImages: [{ cid: CID, filename: "logo.png", contentType: "image/png", content }],
  };
}
