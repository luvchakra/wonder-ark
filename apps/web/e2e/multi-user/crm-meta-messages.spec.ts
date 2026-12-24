import { expect, test } from "@playwright/test";
import { createCipheriv, createHmac, randomBytes } from "node:crypto";
import { adminClient, loadTenants } from "../support/tenants";
import { loginAs } from "./support";

/**
 * CRM-META-APP-01: an Instagram message signed with a business's own Meta App Secret reaches
 * that business's Conversations, where it can be answered; the same secret can't write to
 * anyone else. Nothing is sent to Meta: the reply is typed, never submitted.
 */

const SECRET = "e2e-qa-app-secret";
const ACCOUNT = `e2e-qa-ig-${Date.now()}`;
const TEXT = "e2e-qa Is the blue one in stock?";

/** The packed format of core crypto/api-key.ts#encryptApiKey: iv, auth tag, ciphertext. */
function encrypt(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(process.env.API_KEY_ENCRYPTION_SECRET!, "base64"), iv);
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

test("CRM-META-APP-01 an Instagram message arrives through the business's own Meta app", async ({ page, request }) => {
  test.skip(!process.env.API_KEY_ENCRYPTION_SECRET, "needs the local stack's encryption secret");
  const businessA = loadTenants().businesses.A;
  const crm = adminClient("crm");
  const channel = await crm.from("channels").insert({ business_id: businessA.id, kind: "social", name: "e2e-qa Instagram" }).select("id").single();
  expect(channel.error).toBeNull();
  const account = await crm
    .from("channel_accounts")
    .insert({ business_id: businessA.id, channel_id: channel.data!.id, provider: "instagram", external_account_id: ACCOUNT, access_token_encrypted: encrypt("e2e-qa-token"), app_secret_encrypted: encrypt(SECRET) })
    .select("id")
    .single();
  expect(account.error).toBeNull();

  const post = (accountId: string, secret: string, message: object) => {
    const data = JSON.stringify({ object: "instagram", entry: [{ id: accountId, time: Date.now(), messaging: [{ sender: { id: "e2e-qa-customer" }, recipient: { id: accountId }, timestamp: Date.now(), message }] }] });
    const signature = `sha256=${createHmac("sha256", secret).update(data).digest("hex")}`;
    return request.post("/api/webhooks/crm-meta", { data, headers: { "content-type": "application/json", "x-hub-signature-256": signature } });
  };

  try {
    expect((await post(ACCOUNT, "someone-elses-secret", { mid: "e2e-qa-0", text: TEXT })).status()).toBe(401);
    // Twice, as Meta does when it retries, and once as Meta's echo of the business's own message.
    for (let i = 0; i < 2; i++) expect((await post(ACCOUNT, SECRET, { mid: `${ACCOUNT}-1`, text: TEXT })).status()).toBe(200);
    expect((await post(ACCOUNT, SECRET, { mid: `${ACCOUNT}-2`, text: "e2e-qa echo", is_echo: true })).status()).toBe(200);
    const stored = await crm.from("interaction").select("content_excerpt, requires_response, conversation_id").eq("business_id", businessA.id).eq("external_actor_id", "e2e-qa-customer");
    expect(stored.data).toHaveLength(1);
    expect(stored.data![0]).toMatchObject({ content_excerpt: TEXT, requires_response: true });

    await loginAs(page, "ownerA");
    await page.goto(`/${businessA.slug}/crm/conversations?conversationId=${stored.data![0]!.conversation_id}`);
    await expect(page.getByText(TEXT)).toBeVisible();
    await expect(page.getByPlaceholder("Type an Instagram reply...")).toBeVisible();

    // The verify token shown on Channels is the one the webhook answers Meta's check with.
    await page.goto(`/${businessA.slug}/crm/channels`);
    await page.getByRole("button", { name: "Values for your Meta app's webhook" }).click();
    const token = (await page.getByText(new RegExp(`^${businessA.id}\\.`)).textContent())!;
    const verify = await request.get(`/api/webhooks/crm-meta?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=42`);
    expect(await verify.text()).toBe("42");
  } finally {
    await crm.from("conversation").delete().eq("business_id", businessA.id).eq("primary_channel", "instagram");
    await crm.from("channels").delete().eq("id", channel.data!.id);
  }
});
