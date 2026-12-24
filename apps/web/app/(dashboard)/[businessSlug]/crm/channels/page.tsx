import { notFound } from "next/navigation";
import { resolveBusinessIdBySlug } from "@cofounderai/core/businesses/resolve";
import { getBusiness } from "@cofounderai/module-crm/lib/tenancy/queries";
import { listChannels } from "@cofounderai/module-crm/lib/channels/queries";
import { listChannelAccounts } from "@cofounderai/module-crm/lib/channel-accounts/queries";
import { getInstantAckText } from "@cofounderai/module-crm/lib/instant-reply/settings";
import { ChannelsView } from "@cofounderai/module-crm/components/channels/channels-view";
import { ChannelAccountsPanel } from "@cofounderai/module-crm/components/channels/channel-accounts-panel";
import { metaVerifyTokenFor } from "@cofounderai/module-crm/lib/webhooks/verify-token";
import { platformKey } from "@cofounderai/core/admin/platform-key-store";
import { SITE_URL } from "@cofounderai/core/site";
import {
  createChannelAction,
  setChannelActiveAction,
  connectMetaAccountAction,
  disconnectChannelAccountAction,
  setInstantReplyModeAction,
  saveInstantAckTextAction,
} from "./actions";

export default async function CrmChannelsPage({ params }: { params: Promise<{ businessSlug: string }> }) {
  const { businessSlug } = await params;
  const businessId = await resolveBusinessIdBySlug(businessSlug);
  if (!businessId) notFound();
  const business = await getBusiness(businessId);
  if (!business) notFound();

  const [channels, accounts, ack, platformSecret] = await Promise.all([
    listChannels(businessId),
    listChannelAccounts(businessId),
    getInstantAckText(businessId),
    platformKey("CRM_META_APP_SECRET"),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Channels</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          The inboxes {business.name} receives customer messages through.
        </p>
      </div>

      <ChannelsView
        channels={channels}
        createAction={createChannelAction.bind(null, businessId)}
        setActiveAction={setChannelActiveAction.bind(null, businessId)}
      />

      <ChannelAccountsPanel
        channels={channels}
        accounts={accounts}
        connectAction={connectMetaAccountAction.bind(null, businessId)}
        disconnectAction={disconnectChannelAccountAction.bind(null, businessId)}
        setInstantReplyModeAction={setInstantReplyModeAction.bind(null, businessId)}
        ackText={ack.text}
        saveAckTextAction={saveInstantAckTextAction.bind(null, businessId)}
        webhook={{ callbackUrl: `${SITE_URL}/api/webhooks/crm-meta`, verifyToken: metaVerifyTokenFor(businessId) }}
        hasPlatformSecret={Boolean(platformSecret)}
        whatsappHref={`/${businessSlug}/crm/whatsapp`}
      />
    </div>
  );
}
