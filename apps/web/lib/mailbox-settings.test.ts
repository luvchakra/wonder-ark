/** DISC-CAMP-P0-02.5: after connecting, a person goes back only to a page of the same business. */
import { describe, expect, it } from "vitest";
import { mailboxReturnPath, mailboxSettingsHref } from "./mailbox-settings";

describe("the way back from the mailbox settings", () => {
  it("returns to the campaign it was opened from", () => {
    const campaign = "/acme/discovery/offerings/p1/campaigns/c1?preview=1";
    const href = mailboxSettingsHref("/acme", campaign);
    expect(href).toBe("/acme/admin/mailbox?next=%2Facme%2Fdiscovery%2Fofferings%2Fp1%2Fcampaigns%2Fc1%3Fpreview%3D1");
    expect(mailboxReturnPath("/acme", new URL(href, "https://x.example").searchParams.get("next"))).toBe(campaign);
    expect(mailboxSettingsHref("/acme")).toBe("/acme/admin/mailbox");
  });

  it.each([
    null,
    "",
    "https://evil.example/acme/discovery/x",
    "//evil.example/acme/discovery/x",
    "/\\evil.example/acme/discovery/x",
    "javascript:alert(1)",
    "/other/discovery/offerings",
    "/acme/discovery/../../other/discovery/offerings",
    "/acme/admin/users",
  ])("goes nowhere for %s", (next) => {
    expect(mailboxReturnPath("/acme", next)).toBeNull();
  });
});
