import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LegalDocument } from "@cofounderai/core/privacy/legal-acceptance";
import { UpdateNotice } from "./update-notice";

// PLATFORM-P1-09.4: an update notice is one short line with the link, and no details.
const html = (documents: LegalDocument[]) => renderToStaticMarkup(createElement(UpdateNotice, { documents }));
const text = (documents: LegalDocument[]) => html(documents).replace(/<[^>]+>/g, "").replaceAll("&#x27;", "'");

describe("UpdateNotice", () => {
  it("announces a new Privacy Policy in one line and links to it", () => {
    expect(text(["privacy"])).toBe("We've updated our Privacy Policy. Read it here.");
    expect(html(["privacy"])).toContain('href="/privacy"');
  });

  it("announces new Terms of Service in one line and links to them", () => {
    expect(text(["terms"])).toBe("We've updated our Terms of Service. Read them here.");
    expect(html(["terms"])).toContain('href="/terms"');
  });

  it("announces both in one line and links to each", () => {
    expect(text(["terms", "privacy"])).toBe("We've updated our Terms of Service and Privacy Policy.");
    expect(html(["terms", "privacy"])).toContain('href="/terms"');
    expect(html(["terms", "privacy"])).toContain('href="/privacy"');
  });
});
