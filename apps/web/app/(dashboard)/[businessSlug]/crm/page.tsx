import Link from "@cofounderai/core/navigation/link";
import { notFound } from "next/navigation";
import { resolveBusinessIdBySlug } from "@cofounderai/core/businesses/resolve";
import { getBusiness } from "@cofounderai/module-crm/lib/tenancy/queries";
import { listTickets, listEmployeeOptions } from "@cofounderai/module-crm/lib/tickets/queries";
import { countConversationsNeedingResponse } from "@cofounderai/module-crm/lib/conversations/queries";
import { listChannels } from "@cofounderai/module-crm/lib/channels/queries";
import { InboxView } from "@cofounderai/module-crm/components/tickets/inbox-view";
import { createTicketAction, updateTicketStatusAction, assignTicketAction, convertTicketToProspectAction } from "./actions";

export default async function CrmInboxPage({ params }: { params: Promise<{ businessSlug: string }> }) {
  const { businessSlug } = await params;
  const businessId = await resolveBusinessIdBySlug(businessSlug);
  if (!businessId) notFound();
  const business = await getBusiness(businessId);
  if (!business) notFound();

  const [tickets, channels, employees, needingReply] = await Promise.all([
    listTickets(businessId),
    listChannels(businessId),
    listEmployeeOptions(businessId),
    countConversationsNeedingResponse(businessId),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Inbox</h1>
        {/* CRM-06.2: customer messages arrive in Conversations, not in this ticket list. */}
        <p className="mt-1 text-sm text-muted-foreground">
          {business.name}&apos;s tickets.{" "}
          <Link
            href={`/${businessSlug}/crm/conversations${needingReply > 0 ? "?needsResponse=1" : ""}`}
            className="font-medium text-primary hover:underline"
          >
            {needingReply === 0
              ? "See customer messages"
              : needingReply === 1
                ? "1 customer conversation needs a reply"
                : `${needingReply} customer conversations need a reply`}
          </Link>
        </p>
      </div>

      <InboxView
        businessSlug={businessSlug}
        tickets={tickets}
        channels={channels}
        employees={employees}
        createAction={createTicketAction.bind(null, businessId)}
        updateStatusAction={updateTicketStatusAction.bind(null, businessId)}
        assignAction={assignTicketAction.bind(null, businessId)}
        convertToProspectAction={convertTicketToProspectAction.bind(null, businessId)}
      />
    </div>
  );
}
