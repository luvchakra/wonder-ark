import { createHmac, randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { encryptSecret, insertRow, rows, withBusiness } from "../support/jobs";
import { loadTenants } from "../support/tenants";

/**
 * ARK-04: messages that arrive properly signed are stored for the right business, once.
 * Instagram direct messages and the page a person answers from are in
 * crm-meta-messages.spec.ts (CRM-META-APP-01). Automatic replies stay off (the default), so
 * nothing is sent to Meta.
 */

const SECRET = "e2e-qa-app-secret";

async function deliver(request: APIRequestContext, route: "crm-whatsapp" | "crm-meta", payload: object, secret = SECRET) {
  const data = JSON.stringify(payload);
  const signature = `sha256=${createHmac("sha256", secret).update(data).digest("hex")}`;
  return request.post(`/api/webhooks/${route}`, { data, headers: { "content-type": "application/json", "x-hub-signature-256": signature } });
}

test("a WhatsApp message becomes a conversation and a lead, and delivery updates are recorded", async ({ request }) => {
  await withBusiness("WhatsApp inbox", ["crm"], async (businessId) => {
    const phone_number_id = `e2e-qa-${businessId}`;
    await insertRow("crm", "channel_connection", {
      business_id: businessId, channel: "whatsapp", provider: "whatsapp_cloud_api", external_account_id: phone_number_id, access_token_encrypted: encryptSecret("e2e-qa-token"), app_secret_encrypted: encryptSecret(SECRET),
    });
    const send = (value: object, secret?: string) =>
      deliver(request, "crm-whatsapp", { object: "whatsapp_business_account", entry: [{ id: "e2e-qa", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id }, ...value } }] }] }, secret);
    const from = "919800000001";
    const text = "e2e-qa What is the price of the blue one?";
    const message = { messages: [{ id: `wamid.${businessId}`, from, timestamp: "1766500000", type: "text", text: { body: text } }] };

    expect((await send(message, "someone-elses-secret")).status()).toBe(401);
    expect(await rows("crm", "interaction", { business_id: businessId })).toEqual([]);

    // Twice, as Meta does when it retries.
    for (let i = 0; i < 2; i++) {
      const response = await send(message);
      expect(response.status()).toBe(200);
      expect(await response.json()).toEqual({ processed: 1 });
    }
    const [stored, ...rest] = await rows("crm", "interaction", { business_id: businessId });
    expect(rest).toEqual([]);
    expect(stored).toMatchObject({ channel: "whatsapp", direction: "inbound", content_excerpt: text, external_actor_id: from, requires_response: true });
    expect(new Date(stored!.occurred_at as string).getTime()).toBe(1766500000_000);
    const leads = await rows("crm", "lead", { business_id: businessId }, "party_id, source_module");
    expect(leads).toEqual([{ party_id: expect.any(String), source_module: "whatsapp" }]);
    expect(await rows("crm", "conversation", { business_id: businessId }, "id, party_id, primary_channel")).toEqual([
      { id: stored!.conversation_id, party_id: leads[0]!.party_id, primary_channel: "whatsapp" },
    ]);

    // Meta reports what happened to a reply sent from here.
    const reply = (id: string) =>
      insertRow("crm", "interaction", { business_id: businessId, conversation_id: stored!.conversation_id, channel: "whatsapp", direction: "outbound", external_message_id: id, status: "responded" });
    const delivered = await reply(`wamid.delivered.${businessId}`);
    const failed = await reply(`wamid.failed.${businessId}`);
    const status = (row: Record<string, unknown>, value: string) => ({ id: row.external_message_id, status: value, timestamp: "1766500100", recipient_id: from });
    expect((await send({ statuses: [status(delivered, "delivered"), status(failed, "failed")] })).status()).toBe(200);
    expect((await rows("crm", "interaction", { id: delivered.id }))[0]).toMatchObject({ status: "responded", metadata: { providerStatus: "delivered" } });
    expect((await rows("crm", "interaction", { id: failed.id }))[0]).toMatchObject({ status: "failed" });
  });
});

test("a Facebook Messenger message and an Instagram comment reach the business's inbox", async ({ request }) => {
  await withBusiness("Meta inbox", ["crm"], async (businessId) => {
    const channel = await insertRow("crm", "channels", { business_id: businessId, kind: "social", name: "e2e-qa Social" });
    const account = async (provider: string) => {
      const external_account_id = `e2e-qa-${provider}-${businessId}`;
      await insertRow("crm", "channel_accounts", { business_id: businessId, channel_id: channel.id, provider, external_account_id, access_token_encrypted: encryptSecret("e2e-qa-token"), app_secret_encrypted: encryptSecret(SECRET) });
      return external_account_id;
    };
    const page = await account("facebook_messenger");
    const instagram = await account("instagram");
    const time = 1766500000;
    const messenger = { object: "page", entry: [{ id: page, time: time * 1000, messaging: [{ sender: { id: "e2e-qa-fb" }, recipient: { id: page }, timestamp: time * 1000, message: { mid: `m-${businessId}`, text: "e2e-qa Do you deliver on Sunday?" } }] }] };
    const comment = { object: "instagram", entry: [{ id: instagram, time, changes: [{ field: "comments", value: { id: `c-${businessId}`, text: "e2e-qa How much is this?", from: { id: "e2e-qa-ig" }, media: { id: "e2e-qa-post" } } }] }] };

    for (const payload of [messenger, comment]) {
      expect((await deliver(request, "crm-meta", payload, "someone-elses-secret")).status()).toBe(401);
      for (let i = 0; i < 2; i++) expect(await (await deliver(request, "crm-meta", payload)).json()).toEqual({ processed: 1 });
    }

    const stored = await rows("crm", "interaction", { business_id: businessId }, "channel, interaction_type, content_excerpt, external_actor_id, requires_response");
    expect(stored).toHaveLength(2);
    expect(stored).toEqual(
      expect.arrayContaining([
        { channel: "facebook_messenger", interaction_type: "message", content_excerpt: "e2e-qa Do you deliver on Sunday?", external_actor_id: "e2e-qa-fb", requires_response: true },
        { channel: "instagram", interaction_type: "comment", content_excerpt: "e2e-qa How much is this?", external_actor_id: "e2e-qa-ig", requires_response: false },
      ]),
    );
  });
});

test("an emailed reply reaches the prospect it came from, or else the customer's job", async ({ request }) => {
  await withBusiness("Email inbox", ["discovery", "fsm"], async (businessId) => {
    const send = (body: object) => request.post("/api/webhooks/email-inbound", { data: body, headers: { "x-webhook-secret": process.env.EMAIL_INBOUND_WEBHOOK_SECRET! } });

    const product = await insertRow("discovery", "products", { business_id: businessId, name: "e2e-qa Offering" });
    const [workspace] = await rows("discovery", "workspaces", { product_id: product.id }, "id");
    const prospect = await insertRow("discovery", "prospects", { workspace_id: workspace!.id, company_name: "e2e-qa Prospect" });
    const prospectEmail = `prospect-${businessId}@e2e.wonderark.test`;
    await insertRow("discovery", "contacts", { workspace_id: workspace!.id, prospect_id: prospect.id, email: prospectEmail });
    const reply = { from: prospectEmail, subject: "Re: hello", text: "e2e-qa Please call me.", messageId: `<${randomUUID()}@e2e.wonderark.test>` };
    for (let i = 0; i < 2; i++) expect(await (await send(reply)).json()).toMatchObject({ matched: true });
    expect(await rows("discovery", "messages", { prospect_id: prospect.id }, "direction, content")).toEqual([{ direction: "inbound", content: "Subject: Re: hello\n\ne2e-qa Please call me." }]);
    expect(await rows("discovery", "conversations", { prospect_id: prospect.id }, "status")).toEqual([{ status: "replied" }]);

    const customerEmail = `customer-${businessId}@e2e.wonderark.test`;
    const party = await insertRow("core", "parties", { business_id: businessId, name: "e2e-qa Customer", email: customerEmail });
    await insertRow("fsm", "jobs", { business_id: businessId, party_id: party.id, description: "e2e-qa Job", created_by: loadTenants().users.ownerB.id });
    const jobReply = { from: customerEmail, text: "e2e-qa Running late.", messageId: `<${randomUUID()}@e2e.wonderark.test>` };
    // Delivered twice at the same moment, and once more later: stored once, on one thread.
    const answers = await Promise.all([send(jobReply), send(jobReply)]);
    answers.push(await send(jobReply));
    const ids = await Promise.all(answers.map(async (a) => ((await a.json()) as { messageId: string }).messageId));
    expect(new Set(ids).size).toBe(1);
    expect(await rows("core", "messages", { business_id: businessId }, "direction, body, from_address")).toEqual([{ direction: "inbound", body: "e2e-qa Running late.", from_address: customerEmail }]);
    expect(await rows("core", "threads", { business_id: businessId }, "entity_type")).toHaveLength(1);

    expect(await (await send({ from: `nobody-${businessId}@e2e.wonderark.test`, text: "e2e-qa Hi" })).json()).toMatchObject({ matched: false });
  });
});
