/**
 * EMAIL-BRAND-02 (owner, 2026-12-25): no email makes a mail app ask to "show images", and
 * none hides text. A picture, stylesheet, font or background fetched from the web brings the
 * warning back; hidden preview text is a spam signal.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AUTH_TEMPLATE_NAMES, authEmailTemplate } from "./auth-templates";
import { renderEmailHtml } from "./render";

const LOADS = /<(?:img|picture|source|video|audio|iframe|object|embed|link|script|style|svg|input|v:)\b|\s(?:src|srcset|background|poster)\s*=|url\(|@import|@font-face/i;
const HIDES = /display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:[;"\s]|\.0)|font-size\s*:\s*[01](?:px)?[;"\s]|max-height\s*:\s*0|mso-hide|\shidden[\s>=]|text-indent\s*:\s*-|color\s*:\s*transparent/i;

const problems = (html: string) => [LOADS, HIDES].flatMap((rule) => html.match(rule)?.[0] ?? []);

const base = { brandName: "WonderArk", body: "Hi **Asha**,\n\n- one\n- two", replyToEmail: "a@example.org", websiteUrl: "https://ark.example" };
const action = { label: "Open", url: "https://ark.example/x" };

describe("no email loads anything from the web or hides text", () => {
  it.each([
    ["platform mail", { ...base, platform: true, heading: "Hello", action }],
    ["platform mail with nothing to press", { ...base, platform: true }],
    ["a business's mail to its customer", { ...base, heading: "Your invoice", action }],
    ["a campaign email", { ...base, unsubscribeUrl: "https://ark.example/u" }],
    ["a body with a picture typed or pasted into it", { ...base, body: 'See <img src="https://evil.example/p.png"> here' }],
  ])("%s", (_name, input) => {
    // Escaped markup in a body is text on the page, not a tag, so only real tags count.
    const tags = renderEmailHtml(input).match(/<[^>]+>/g)!.join("\n");
    expect(problems(tags)).toEqual([]);
  });

  it.each(AUTH_TEMPLATE_NAMES)("Supabase's %s email", (name) => {
    expect(problems(authEmailTemplate(name).html)).toEqual([]);
  });

  it.each([
    '<img src="https://ark.example/logo.png">',
    '<td background="https://ark.example/b.png">',
    '<td style="background-image:url(https://ark.example/b.png)">',
    '<link rel="stylesheet" href="https://fonts.example/a.css">',
    '<div style="display:none">preview</div>',
    '<span style="font-size:0;">preview</span>',
  ])("would catch %s", (html) => {
    expect(problems(html)).not.toEqual([]);
  });

  it("every file that sends an email builds it with renderEmailHtml", () => {
    const packages = join(__dirname, "../../..");
    const files = readdirSync(packages, { recursive: true, encoding: "utf8" }).filter(
      (file) => /^[^/]+\/src\/.*\.tsx?$/.test(file) && !/\.test\.|node_modules|\/generated\//.test(file),
    );
    const senders = files.filter((file) => {
      const source = readFileSync(join(packages, file), "utf8");
      return /(?<!function )\b(?:sendPlatformEmail|sendPlatformEmailOnce|sendViaSmtp)\(/.test(source) && !file.endsWith("core/src/email/platform-mailer.ts");
    });
    expect(senders.length).toBeGreaterThan(10);
    expect(senders.filter((file) => !readFileSync(join(packages, file), "utf8").includes("renderEmailHtml("))).toEqual([]);
  });
});
