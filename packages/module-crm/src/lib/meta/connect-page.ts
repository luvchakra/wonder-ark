import { GRAPH_API_BASE, readGraphError } from "./graph";

export type MetaPageProvider = "instagram" | "facebook_messenger";

export type MetaPageCheck = { ok: true; externalAccountId: string; subscribed: boolean } | { ok: false; error: string };

/**
 * CRM-META-APP-01: what connecting Instagram or Messenger does with a Page access token.
 *
 * The account id is read from Meta with the token, never typed in: the webhook files a
 * message under whichever business holds that id, so a business may only claim a Page (or the
 * Instagram account linked to it) whose token it really has. It then asks Meta to deliver that
 * Page's messages to the app. A refusal there is reported, not fatal: the same switch can be
 * made in Meta's dashboard.
 */
export async function checkMetaPage(provider: MetaPageProvider, accessToken: string): Promise<MetaPageCheck> {
  const headers = { Authorization: `Bearer ${accessToken}` };
  try {
    const fields = provider === "instagram" ? "id,instagram_business_account" : "id,category";
    const response = await fetch(`${GRAPH_API_BASE}/me?fields=${fields}`, { headers });
    if (!response.ok) {
      const { message } = await readGraphError(response);
      return { ok: false, error: `Meta didn't accept this as a Page access token.${message ? ` Meta said: ${message}` : ""}` };
    }
    const me = (await response.json()) as { id?: string; category?: string; instagram_business_account?: { id?: string } };
    // Only a Page has a category; a personal or system-user token would name a person here.
    const externalAccountId = provider === "instagram" ? me.instagram_business_account?.id : me.category ? me.id : undefined;
    if (!externalAccountId) {
      return {
        ok: false,
        error:
          provider === "instagram"
            ? "This token's Facebook Page has no Instagram professional account linked to it. Link it in the Page's settings, then try again."
            : "This isn't a Facebook Page's access token. Generate one for the Page itself.",
      };
    }

    const subscription = await fetch(`${GRAPH_API_BASE}/me/subscribed_apps?subscribed_fields=messages`, { method: "POST", headers });
    return { ok: true, externalAccountId, subscribed: subscription.ok };
  } catch {
    return { ok: false, error: "Couldn't reach Meta. Try again in a minute." };
  }
}
