import { describe, expect, it } from "vitest";
import { emailBlocks, tidyFormatting } from "./blocks";
import { renderEmailHtml, textOn } from "./render";

describe("an email's formatting (DISC-CAMP-P0-03.5)", () => {
  it("doesn't take a line that starts in bold for a bullet", () => {
    expect(emailBlocks("**Stock** drifts\n* a\n- b").map((block) => block.kind)).toEqual(["paragraph", "bullets"]);
  });

  it("removes an unclosed mark and a heading's marks, and keeps the rest", () => {
    expect(tidyFormatting("## Title\r\n**a** and **b\n**c**")).toBe("Title\na and b\n**c**");
  });

  it("picks words that can be read on the button's colour", () => {
    expect([textOn("#ffd400"), textOn("#1d4ed8"), textOn("#ffffff"), textOn("#000000")]).toEqual(["#18181b", "#ffffff", "#18181b", "#ffffff"]);
  });

  const email = (look?: { logoCid?: string; color?: string }) =>
    renderEmailHtml({ brandName: 'Field "Desk"', body: "Hello", websiteUrl: null, replyToEmail: "a@example.org", look });

  it("carries the logo inside the message, with the name for apps that show no pictures", () => {
    const html = email({ logoCid: "offering-logo", color: "#ffd400" });
    expect(html.match(/<img[^>]*>/g)).toEqual([expect.stringContaining('src="cid:offering-logo" alt="Field &quot;Desk&quot;"')]);
    expect(html).toContain("border-top:4px solid #ffd400;");
    expect(html).toContain("background-color:#ffd400;");
  });

  it("ignores a colour that isn't one, and looks as before without a look", () => {
    expect(email({ color: 'red;"><script>' })).toBe(email());
    expect(email()).not.toContain("<img");
  });
});
