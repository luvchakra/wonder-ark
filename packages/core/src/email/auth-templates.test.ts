/** EMAIL-BRAND-01: the emails Supabase Auth sends. */
import { describe, expect, it } from "vitest";
import { AUTH_TEMPLATE_NAMES, authEmailTemplate } from "./auth-templates";

describe("authEmailTemplate", () => {
  it.each(AUTH_TEMPLATE_NAMES)("%s matches the file the Supabase project is set from (update with vitest -u)", async (name) => {
    await expect(authEmailTemplate(name).html).toMatchFileSnapshot(`../../../../supabase/templates/${name}.html`);
  });

  it.each([
    ["confirmation", "email"],
    ["recovery", "recovery"],
  ] as const)("%s links to the app with a token hash, so it works on another device", (name, type) => {
    const { html } = authEmailTemplate(name);
    expect(html).toContain(`href="{{ .RedirectTo }}&amp;token_hash={{ .TokenHash }}&amp;type=${type}"`);
    expect(html).not.toContain(".ConfirmationURL");
  });

  it("takes the logo from the project's own site, and never names a local address", () => {
    for (const name of AUTH_TEMPLATE_NAMES) {
      expect(authEmailTemplate(name).html).toContain('src="{{ .SiteURL }}/brand/email-header.png"');
      expect(authEmailTemplate(name).html).not.toContain("localhost");
    }
  });
});
