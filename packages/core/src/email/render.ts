import { brandHex } from "../brand/hex";
import { brand, wordmarkParts } from "../lib/brand";

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** **bold** -> <strong>, escaping everything else. Mirrors the same markdown-lite subset
 * the chat feature already uses (components/chat/chat-markdown.tsx) -- one small,
 * consistent convention across the app rather than a second parser. */
function inlineToHtml(text: string): string {
  return text
    .split(/(\*\*.+?\*\*)/g)
    .map((part) => {
      const match = part.match(/^\*\*(.+)\*\*$/);
      return match ? `<strong>${escapeHtml(match[1] ?? "")}</strong>` : escapeHtml(part);
    })
    .join("");
}

const TEXT_STYLE = "font-size:15px;line-height:1.6;color:#27272a;";
const BULLET = /^[-*•]\s+/;

/** One line ending everywhere: a text saved from a form has Windows line endings, which
 * hid its blank lines and ran the whole email into one paragraph (DISC-CAMP-P0-03.3). */
const unixLines = (body: string) => body.replace(/\r\n?/g, "\n");

/** Blank lines separate paragraphs, a line break inside one is kept (a signature's lines),
 * and lines starting with "- " become a list. */
function bodyToHtmlParagraphs(body: string): string {
  const html: string[] = [];
  for (const block of unixLines(body).split(/\n[^\S\n]*\n\s*/)) {
    const lines = block.split("\n").map((line) => line.trim()).filter(Boolean);
    for (let at = 0; at < lines.length; ) {
      const bullets = BULLET.test(lines[at]!);
      let end = at;
      while (end < lines.length && BULLET.test(lines[end]!) === bullets) end += 1;
      const run = lines.slice(at, end);
      html.push(
        bullets
          ? `<ul style="margin:0 0 16px;padding:0 0 0 20px;${TEXT_STYLE}">${run.map((line) => `<li style="margin:0 0 6px;">${inlineToHtml(line.replace(BULLET, ""))}</li>`).join("")}</ul>`
          : `<p style="margin:0 0 16px;${TEXT_STYLE}">${run.map(inlineToHtml).join("<br>")}</p>`,
      );
      at = end;
    }
  }
  return html.join("");
}

export type EmailAction = { label: string; url: string };

const buttonHtml = ({ label, url }: EmailAction, color: string) => `
                <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:8px;">
                  <tr>
                    <td style="border-radius:6px;background-color:${color};">
                      <a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 20px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;">${escapeHtml(label)}</a>
                    </td>
                  </tr>
                </table>`;

const linkBelowHtml = (url: string, color: string) => `
                <p style="margin:20px 0 0;font-size:12px;line-height:1.5;color:${color};word-break:break-all;">Or open this link:<br><a href="${escapeHtml(url)}" style="color:${color};">${escapeHtml(url)}</a></p>`;

/**
 * EMAIL-BRAND-02 (owner, 2026-12-25: no email may make a mail app ask to "show images"):
 * the platform's name set in the logo's two colours, as text. The logo picture had to be
 * fetched from the web, which mail apps block until the reader agrees, and Supabase's
 * emails can't carry an attached one. BRAND-14: when a logo is uploaded, the platform's
 * mailer puts it in this place as part of the message itself (platform-mailer.ts).
 */
export function wordmarkHtml(name: string): string {
  const [first, last] = wordmarkParts(name);
  const hex = brandHex();
  return `<p style="margin:0;font-size:24px;line-height:1.2;font-weight:700;color:${hex.navy};">${escapeHtml(first)}<span style="color:${hex.blueAction};">${escapeHtml(last)}</span></p><p style="margin:4px 0 0;font-size:12px;line-height:1.4;color:${hex.slate};">${escapeHtml(brand().tagline)}</p>`;
}

/**
 * A minimal, inline-styled HTML email -- inline styles because most email clients strip
 * <style> blocks, so this is the only reliable way to get consistent formatting. The
 * brand header is the sender's own product/business name (there's no logo-upload feature
 * to source an actual image from), the footer links to a real website when one is on
 * file, never a fabricated social link, and without an `action` the CTA is a mailto: reply to the configured
 * from-address -- the only "call to action" that's genuinely real without inventing a
 * scheduling/booking integration this app doesn't have.
 *
 * Every email the app sends is built here, and it loads nothing from the web and hides no
 * text (EMAIL-BRAND-02, checked by no-remote-content.test.ts).
 */
export function renderEmailHtml(input: {
  brandName: string;
  body: string;
  websiteUrl: string | null;
  replyToEmail: string;
  /**
   * BRAND-11: the platform's own transactional mail (invitations, access changes,
   * billing) carries the WonderArk name and tagline. Off by default: a business's mail to
   * its own customers keeps the business's name, not ours (§19).
   */
  platform?: boolean;
  /** PRIV-1: outreach email carries a visible one-click unsubscribe link in the footer,
   * alongside the List-Unsubscribe header (privacy/suppression.ts#prepareOutreachEmail). */
  unsubscribeUrl?: string | null;
  /** EMAIL-BRAND-01: the message's title, shown large above the body. */
  heading?: string;
  /** EMAIL-BRAND-01: the one thing to press, instead of a bare link in the body. The address
   * is also written out below it, for clients that don't show buttons and for people who
   * check where a link goes. */
  action?: EmailAction | null;
}): string {
  const { brandName, body, websiteUrl, replyToEmail, platform = false, unsubscribeUrl = null, heading, action = null } = input;
  const header = platform
    ? wordmarkHtml(brandName)
    : `<span style="font-size:18px;font-weight:700;color:#18181b;">${escapeHtml(brandName)}</span>`;
  // Platform mail with nothing to press has no button: "Reply to this email" is for a
  // business writing to someone it wants an answer from.
  const button = action ? { ...action } : platform ? null : { label: "Reply to this email", url: `mailto:${replyToEmail}` };
  const hex = brandHex();
  const buttonColor = platform ? hex.blueAction : "#18181b";
  const headingColor = platform ? hex.navy : "#18181b";
  const footerColor = platform ? hex.slate : "#71717a";
  const footerLink = websiteUrl
    ? ` · <a href="${escapeHtml(websiteUrl)}" style="color:${footerColor};text-decoration:none;">${escapeHtml(
        websiteUrl.replace(/^https?:\/\//, ""),
      )}</a>`
    : "";
  const unsubscribeLink = unsubscribeUrl
    ? ` · <a href="${escapeHtml(unsubscribeUrl)}" style="color:${footerColor};text-decoration:underline;">Unsubscribe</a>`
    : "";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
  </head>
  <body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background-color:#ffffff;border-radius:8px;overflow:hidden;">
            <tr>
              <td style="padding:24px 32px;border-bottom:1px solid #e4e4e7;">
                ${header}
              </td>
            </tr>
            <tr>
              <td style="padding:28px 32px;">
                ${heading ? `<h1 style="margin:0 0 16px;font-size:20px;line-height:1.35;font-weight:700;color:${headingColor};">${escapeHtml(heading)}</h1>` : ""}${bodyToHtmlParagraphs(body)}
${button ? buttonHtml(button, buttonColor) : ""}${action ? linkBelowHtml(action.url, footerColor) : ""}
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px;border-top:1px solid #e4e4e7;">
                <p style="margin:0;font-size:12px;color:${footerColor};">${escapeHtml(brandName)}${footerLink}${unsubscribeLink}</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/** Plain-text fallback for clients that don't render HTML -- same content, ** markers
 * stripped rather than converted, plus the action's link and the unsubscribe link when
 * there is one (PRIV-1). */
export function renderEmailText(body: string, unsubscribeUrl?: string | null, action?: EmailAction | null): string {
  const plain = unixLines(body).replace(/\*\*(.+?)\*\*/g, "$1");
  const text = action ? `${plain}\n\n${action.label}: ${action.url}` : plain;
  return unsubscribeUrl ? `${text}\n\n--\nUnsubscribe: ${unsubscribeUrl}` : text;
}
