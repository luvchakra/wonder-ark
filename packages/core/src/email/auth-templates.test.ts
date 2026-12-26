/** EMAIL-BRAND-01: the emails Supabase Auth sends. */
import { readFileSync } from "node:fs";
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

  // HUB-35: Gmail folds a second email with the same subject, hiding its button.
  it("gives every email with a link its own subject, and the local stack uses the same one", () => {
    const config = readFileSync(new URL("../../../../supabase/config.toml", import.meta.url), "utf8");
    for (const name of AUTH_TEMPLATE_NAMES) {
      const { subject, html } = authEmailTemplate(name);
      if (html.includes(".TokenHash")) expect(subject).toContain("{{ slice .TokenHash 5 9 }}");
      expect(config).toContain(`subject = "${subject}"`);
    }
  });

  it("never names a local address", () => {
    for (const name of AUTH_TEMPLATE_NAMES) expect(authEmailTemplate(name).html).not.toContain("localhost");
  });
});
