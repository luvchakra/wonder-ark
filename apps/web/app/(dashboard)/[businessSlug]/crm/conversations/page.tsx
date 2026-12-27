import { AUTO_ACK_INTERACTION_TYPE } from "@cofounderai/module-crm/lib/instant-reply/acknowledgement";
import Link from "@cofounderai/core/navigation/link";
import { notFound } from "next/navigation";
import { resolveBusinessIdBySlug } from "@cofounderai/core/businesses/resolve";
import { getBusiness } from "@cofounderai/module-crm/lib/tenancy/queries";
import { listConversationQueue } from "@cofounderai/module-crm/lib/conversations/queries";
import { applyConversationQueueFilters } from "@cofounderai/module-crm/lib/conversations/queue";
import type { ConversationStatus } from "@cofounderai/module-crm/lib/conversations/types";
import { getConversationById } from "@cofounderai/module-crm/lib/interactions/queries";
import { getCurrentEmployeeId } from "@cofounderai/module-crm/lib/assignment/queries";
import { listEmployeeOptions } from "@cofounderai/module-crm/lib/tickets/queries";
import { getLead } from "@cofounderai/module-crm/lib/leads/queries";
import { getOpportunity } from "@cofounderai/module-crm/lib/opportunities/queries";
import { getTotalAvailability, listConversationProducts } from "@cofounderai/module-crm/lib/conversations/products";
import { listItemsForBusiness } from "@cofounderai/core/items/queries";
import { hasModule } from "@cofounderai/core/licensing/queries";
import { getConversationWhatsAppWindowStatus } from "@cofounderai/module-crm/lib/whatsapp/messaging";
import { computeSocialReplyWindow } from "@cofounderai/module-crm/lib/social/reply-window";
import { getDraftReplyForInteraction } from "@cofounderai/module-crm/lib/interactions/draft-reply";
import { listWhatsAppTemplates } from "@cofounderai/module-crm/lib/whatsapp/templates";
import { isHighCommercialIntent } from "@cofounderai/module-crm/lib/interactions/intent-classification";
import type { MessageIntent } from "@cofounderai/module-crm/lib/interactions/intent-classification";
import { getConversationSummary } from "@cofounderai/module-crm/lib/ai/conversation-summary";
import { getParty } from "@cofounderai/core/parties/queries";
import { formatDateTime } from "@cofounderai/core/lib/format";
import { Alert, AlertDescription } from "@cofounderai/core/ui/alert";
import { Badge } from "@cofounderai/core/ui/badge";
import { Button } from "@cofounderai/core/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@cofounderai/core/ui/card";
import { EmptyState } from "@cofounderai/core/ui/empty-state";
import { Input } from "@cofounderai/core/ui/input";
import { Label } from "@cofounderai/core/ui/label";
import { NativeSelect } from "@cofounderai/core/ui/native-select";
import { SubmitButton } from "@cofounderai/core/ui/submit-button";
import { Inbox, MessageCircle, Trash2 } from "lucide-react";
import {
  addConversationProductAction,
  assignConversationAction,
  checkResponseQualityAction,
  createLeadFromInteractionAction,
  createOpportunityFromInteractionAction,
  createTaskFromInteractionAction,
  createWaitlistAction,
  generateConversationSummaryAction,
  generateReplyDraftAction,
  markInteractionNotActionableAction,
  removeConversationProductAction,
  sendSocialReplyAction,
  sendWhatsAppMediaAction,
  sendWhatsAppReplyAction,
  sendWhatsAppTemplateAction,
} from "./actions";
import { ConversationSummaryCard } from "./conversation-summary-card";
import { WhatsAppReplyForm } from "./reply-form";
import { getReplyDraft } from "@cofounderai/module-crm/lib/ai/reply-draft";
import { getAutoReplyForInteraction } from "@cofounderai/module-crm/lib/ai/auto-reply-queries";
import { AI_REPLY_MODE_LABELS, AUTO_REPLY_REASON_LABELS } from "@cofounderai/module-crm/lib/ai/auto-reply-core";
import { listChannelConnections } from "@cofounderai/module-crm/lib/channel-connections/queries";
import { WhatsAppMediaSendForm } from "./media-send-form";
import { WhatsAppTemplateSendForm } from "./template-send-form";
import { ExportMenu } from "@cofounderai/core/export-ui/export-menu";

const STATUSES: ConversationStatus[] = ["new", "open", "waiting", "resolved"];

const QUICK_FILTERS: { key: "needsResponse" | "assignedToMe" | "overdue" | "highIntent"; label: string }[] = [
  { key: "needsResponse", label: "Needs response" },
  { key: "assignedToMe", label: "Assigned to me" },
  { key: "overdue", label: "Overdue" },
  { key: "highIntent", label: "High intent" },
];

function conversationHref(businessSlug: string, params: Record<string, string | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const query = search.toString();
  return `/${businessSlug}/crm/conversations${query ? `?${query}` : ""}`;
}

/**
 * CRM-06.2's Unified Inbox: left (filters/queues), center (conversation list), right
 * (conversation + CRM context) -- the backlog's own three-region layout, a real
 * three-column grid at `md` and up. Below `md`, three real columns don't fit: only one
 * pane shows at a time -- the list, or (once `?conversationId=` is set) the detail pane
 * with a back link -- per docs/design/claude-ui-design-rules.md rule 5's
 * "screen-size-appropriate layout." Each pane is rendered exactly once in the tree
 * (visibility toggled per breakpoint via a wrapper class) rather than duplicated per
 * breakpoint, since the filter form and assign form both contain fixed `id`s that would
 * collide if mounted twice at once.
 *
 * CRM-06.3's assign/reassign control lives in the right pane (`assignEntity()` already
 * supports "conversation" generically since CRM-05.4) -- "unassigned queue" is just the
 * Owner filter's own "Unassigned" option, not a separate screen.
 *
 * CRM-07.6/07.7/07.8: a WhatsApp conversation's right pane also shows either a free-form
 * reply composer (within the 24-hour customer service window) or a template-send form
 * (once it's closed, the one send path Meta still allows). An Instagram or
 * Messenger one shows the same composer while Meta allows a reply (CRM-META-APP-01). CRM-09.6 adds an AI-suggested draft (template-by-
 * intent, not a real model call -- see draft-reply.ts's own doc comment) above that
 * composer, computed from the conversation's last inbound message.
 *
 * CRM-12.2 adds a real AI-generated conversation summary card (unresolved questions,
 * promised actions, sentiment, next action) just below the lead/opportunity badges --
 * see `lib/ai/conversation-summary.ts`, an explicit click, not automatic on selection.
 */
export default async function CrmConversationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ businessSlug: string }>;
  searchParams: Promise<{
    conversationId?: string;
    needsResponse?: string;
    assignedToMe?: string;
    overdue?: string;
    highIntent?: string;
    channel?: string;
    status?: string;
    ownerId?: string;
  }>;
}) {
  const { businessSlug } = await params;
  const businessId = await resolveBusinessIdBySlug(businessSlug);
  if (!businessId) notFound();
  const search = await searchParams;
  const business = await getBusiness(businessId);
  if (!business) notFound();

  const [queue, employees, myEmployeeId] = await Promise.all([
    listConversationQueue(businessId),
    listEmployeeOptions(businessId),
    getCurrentEmployeeId(businessId),
  ]);
  const employeeById = new Map(employees.map((e) => [e.id, e]));

  const channels = [...new Set(queue.map((c) => c.primary_channel))].sort();
  const rows = applyConversationQueueFilters(
    queue,
    {
      needsResponse: search.needsResponse === "1",
      assignedToMe: search.assignedToMe === "1",
      overdue: search.overdue === "1",
      highIntent: search.highIntent === "1",
      channel: search.channel || undefined,
      status: (search.status as ConversationStatus | undefined) || undefined,
      ownerId: search.ownerId || undefined,
    },
    myEmployeeId,
  );

  const selectedId = search.conversationId ?? rows[0]?.id;
  const selected = selectedId ? await getConversationById(businessId, selectedId) : null;
  const selectedParty = selected?.party_id ? await getParty(selected.party_id) : null;
  const selectedLead = selected?.lead_id ? await getLead(businessId, selected.lead_id) : null;
  const selectedOpportunity = selected?.opportunity_id ? await getOpportunity(businessId, selected.opportunity_id) : null;
  const whatsAppWindow = selected && selected.primary_channel === "whatsapp" ? await getConversationWhatsAppWindowStatus(businessId, selected.id) : null;
  const whatsAppTemplates = selected && selected.primary_channel === "whatsapp" && !whatsAppWindow?.withinWindow ? await listWhatsAppTemplates(businessId, { activeOnly: true }) : [];
  // CRM-META-APP-01: what Meta still allows on an Instagram or Messenger conversation.
  const socialWindow =
    selected && (selected.primary_channel === "instagram" || selected.primary_channel === "facebook_messenger") ? computeSocialReplyWindow(selected.interactions, new Date()) : null;
  const lastInboundInteraction = selected ? [...selected.interactions].reverse().find((i) => i.direction === "inbound") : undefined;
  const suggestedReply =
    selected && whatsAppWindow?.withinWindow && lastInboundInteraction ? await getDraftReplyForInteraction(businessId, lastInboundInteraction.id) : null;
  const replyDraft = whatsAppWindow?.withinWindow && lastInboundInteraction ? await getReplyDraft(businessId, lastInboundInteraction.id) : null;
  const conversationSummary = selected ? await getConversationSummary(businessId, selected.id) : null;
  // PLATFORM-P1-12.5/12.6: the business's AI reply mode, and what happened to the automatic
  // reply for the latest customer message (when one was attempted).
  const aiReplyMode =
    selected?.primary_channel === "whatsapp"
      ? ((await listChannelConnections(businessId)).find((c) => c.channel === "whatsapp" && c.status !== "disconnected")?.ai_reply_mode ?? null)
      : null;
  const autoReply = aiReplyMode && lastInboundInteraction ? await getAutoReplyForInteraction(businessId, lastInboundInteraction.id) : null;

  // CRM-10.2: products this specific conversation has expressed interest in, each with
  // a live (never stored) Inventory availability figure -- ADR-10's degraded mode
  // means the section itself still renders with no Inventory license, only each
  // product's own availability collapses to "not available" (getTotalAvailability()'s
  // own doc comment). The add-product picker still needs Inventory's real catalog, so
  // that form alone is hidden when unlicensed (same precedent the Opportunity detail
  // page's own Products section already established).
  const inventoryLicensed = await hasModule(businessId, "inventory");
  const conversationProducts = selected ? await listConversationProducts(businessId, selected.id) : [];
  const availabilityByItemId = new Map(
    await Promise.all(conversationProducts.map(async (p) => [p.itemId, await getTotalAvailability(businessId, p.itemId)] as const)),
  );
  const availableItemsForPicker = inventoryLicensed ? (await listItemsForBusiness(businessId)).filter((item) => item.status === "active") : [];

  const activeFilterParams = { channel: search.channel, status: search.status, ownerId: search.ownerId };
  const isQuickFilterOn = (key: string) => search[key as keyof typeof search] === "1";

  const filterBar = (
    <div className="flex flex-col gap-3 rounded-2xl border border-border p-3">
      <div className="flex flex-wrap gap-2">
        {QUICK_FILTERS.map((f) => (
          <Button key={f.key} asChild size="sm" variant={isQuickFilterOn(f.key) ? "secondary" : "outline"}>
            <Link href={conversationHref(businessSlug, { ...activeFilterParams, [f.key]: isQuickFilterOn(f.key) ? undefined : "1" })}>{f.label}</Link>
          </Button>
        ))}
      </div>
      <form method="get" className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="channel">Channel</Label>
          <NativeSelect id="channel" name="channel" defaultValue={search.channel ?? ""}>
            <option value="">All channels</option>
            {channels.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="status">Status</Label>
          <NativeSelect id="status" name="status" defaultValue={search.status ?? ""}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s} className="capitalize">
                {s}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ownerId">Owner</Label>
          <NativeSelect id="ownerId" name="ownerId" defaultValue={search.ownerId ?? ""}>
            <option value="">All owners</option>
            <option value="unassigned">Unassigned</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.full_name ?? e.email ?? "Unnamed"}
              </option>
            ))}
          </NativeSelect>
        </div>
        <Button type="submit" size="sm" variant="outline">
          Apply
        </Button>
      </form>
    </div>
  );

  const list = (
    <div className="flex flex-col divide-y rounded-2xl border border-border">
      {rows.length === 0 ? (
        <EmptyState icon={Inbox} message="No conversations match this view." />
      ) : (
        rows.map((row) => (
          <Link
            key={row.id}
            href={conversationHref(businessSlug, { ...activeFilterParams, ...Object.fromEntries(QUICK_FILTERS.filter((f) => isQuickFilterOn(f.key)).map((f) => [f.key, "1"])), conversationId: row.id })}
            className={`flex flex-col gap-1 p-3 text-sm hover:bg-muted/50 ${row.id === selectedId ? "bg-muted/50" : ""}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate font-medium">{row.partyName ?? "Unknown contact"}</span>
              <Badge variant="outline" className="shrink-0 capitalize">
                {row.status}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="capitalize">{row.primary_channel}</span>
              {row.needsResponse ? <Badge variant="destructive">Needs response</Badge> : null}
              {row.overdue ? <Badge variant="destructive">Overdue</Badge> : null}
              <span>{employeeById.get(row.assigned_to ?? "")?.full_name ?? "Unassigned"}</span>
              {row.last_interaction_at ? <span>{formatDateTime(row.last_interaction_at)}</span> : null}
            </div>
          </Link>
        ))
      )}
    </div>
  );

  const detail = selected ? (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">
            {selectedParty ? (
              <Link href={`/${businessSlug}/crm/customers/${selectedParty.id}`} className="hover:underline">
                {selectedParty.name}
              </Link>
            ) : (
              "Unknown contact"
            )}
          </CardTitle>
          <Badge variant="outline" className="capitalize">
            {selected.status}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
          {selectedLead ? <Badge variant="outline">Lead: {selectedLead.status}</Badge> : null}
          {selectedOpportunity ? (
            <Link href={`/${businessSlug}/crm/opportunities/${selectedOpportunity.id}`} className="hover:underline">
              <Badge variant="outline">Opportunity: {selectedOpportunity.status}</Badge>
            </Link>
          ) : null}
        </div>

        <ConversationSummaryCard
          key={selected.id}
          initialSummary={conversationSummary}
          generateAction={generateConversationSummaryAction.bind(null, businessId, selected.id)}
        />

        <div className="flex flex-col gap-3 border-t border-border pt-3">
          <p className="text-sm font-medium">Products of interest</p>
          {conversationProducts.length === 0 ? (
            <p className="text-xs text-muted-foreground">No products linked to this conversation yet.</p>
          ) : (
            <div className="flex flex-col divide-y">
              {conversationProducts.map((product) => {
                const availability = availabilityByItemId.get(product.itemId) ?? null;
                return (
                  <div key={product.id} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{product.itemName}</p>
                      <p className="text-xs text-muted-foreground">{product.quantity ? `Qty ${product.quantity}` : "No quantity"}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="text-xs text-muted-foreground">{availability === null ? "Not available" : `${availability} available`}</span>
                      {availability === 0 ? (
                        product.waitlisted ? (
                          <Badge variant="outline">Waitlisted</Badge>
                        ) : (
                          <form action={createWaitlistAction.bind(null, businessId, product.id)}>
                            <SubmitButton size="sm" variant="outline" pendingText="Adding...">
                              Waitlist
                            </SubmitButton>
                          </form>
                        )
                      ) : null}
                      <form action={removeConversationProductAction.bind(null, businessId, selected.id, product.id)}>
                        <SubmitButton variant="ghost" size="sm">
                          <Trash2 className="size-4" aria-hidden="true" />
                        </SubmitButton>
                      </form>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {availableItemsForPicker.length > 0 ? (
            <form action={addConversationProductAction.bind(null, businessId, selected.id)} className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
              <div className="flex min-w-40 flex-1 flex-col gap-1.5">
                <label htmlFor="itemId" className="text-xs text-muted-foreground">
                  Product
                </label>
                <NativeSelect id="itemId" name="itemId" defaultValue="">
                  <option value="" disabled>
                    Select a product
                  </option>
                  {availableItemsForPicker.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="flex w-24 flex-col gap-1.5">
                <label htmlFor="quantity" className="text-xs text-muted-foreground">
                  Quantity
                </label>
                <Input id="quantity" name="quantity" type="number" min={0} step="0.01" />
              </div>
              <SubmitButton pendingText="Adding...">Add product</SubmitButton>
            </form>
          ) : null}
        </div>

        <form action={assignConversationAction.bind(null, businessId, selected.id)} className="flex items-end gap-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="assignOwnerId">Owner</Label>
            <NativeSelect id="assignOwnerId" name="ownerId" defaultValue={selected.assigned_to ?? ""} className="w-auto">
              <option value="">Unassigned</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.full_name ?? e.email ?? "Unnamed"}
                </option>
              ))}
            </NativeSelect>
          </div>
          <SubmitButton size="sm" variant="outline" pendingText="Assigning...">
            Assign
          </SubmitButton>
        </form>

        <div className="flex flex-col gap-2 border-t border-border pt-3">
          {selected.interactions.length === 0 ? (
            <EmptyState icon={MessageCircle} message="No interactions yet." />
          ) : (
            selected.interactions.map((interaction) => {
              const isHighIntentComment = interaction.interaction_type === "comment" && isHighCommercialIntent(interaction.intent as MessageIntent | null);
              // Row 77's "CRM-07.9" -- ingest-inbound-message.ts already persists Meta's
              // pushed sent/delivered/read/failed status onto metadata.providerStatus
              // (or the interaction's own `status='failed'`) whenever WhatsApp supplies
              // it; this is that data finally surfaced, not new backend logic.
              // CRM-INSTANT-ACK-01: the one automatic message, labelled as such, with
              // whether it actually went out.
              const isAutoAck = interaction.interaction_type === AUTO_ACK_INTERACTION_TYPE;
              const deliveryStatus =
                interaction.direction === "outbound" && ["whatsapp", "instagram", "facebook_messenger"].includes(interaction.channel)
                  ? interaction.status === "failed"
                    ? "Failed"
                    : interaction.status === "processing"
                      ? "Sending"
                      : ((interaction.metadata as { providerStatus?: string } | null)?.providerStatus ?? null)
                  : null;
              const aiAutoReply = (interaction.metadata as { aiAutoReply?: { factsUsed?: { id: string; label: string }[] } } | null)?.aiAutoReply ?? null;
              return (
                <div key={interaction.id} className={`flex flex-col gap-1 rounded-lg border border-border p-2 text-sm ${interaction.direction === "outbound" ? "ml-6" : "mr-6"}`}>
                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    {isAutoAck ? (
                      <span>Automatic acknowledgement -- {interaction.channel}</span>
                    ) : (
                      <span className="capitalize">
                        {interaction.direction} -- {interaction.channel}
                        {interaction.interaction_type === "comment" ? " comment" : ""}
                      </span>
                    )}
                    <div className="flex items-center gap-2">
                      {deliveryStatus ? (
                        <Badge variant={deliveryStatus === "Failed" ? "destructive" : "outline"} className="capitalize">
                          {deliveryStatus}
                        </Badge>
                      ) : null}
                      <span>{formatDateTime(interaction.occurred_at)}</span>
                    </div>
                  </div>
                  <p>{interaction.content_excerpt ?? "(no preview)"}</p>
                  {aiAutoReply ? (
                    <p className="text-xs text-muted-foreground">
                      {interaction.status === "failed" ? "Automatic AI reply -- not sent" : "Sent automatically by AI"}
                      {aiAutoReply.factsUsed?.length ? ` -- based on ${aiAutoReply.factsUsed.map((f) => f.label).join(", ")}` : ""}
                    </p>
                  ) : null}
                  {interaction.requires_response && !interaction.responded_at ? (
                    <div className="flex items-center gap-2">
                      <Badge variant="destructive">Needs response</Badge>
                      <form action={markInteractionNotActionableAction.bind(null, businessId, interaction.id)}>
                        <SubmitButton size="sm" variant="ghost" pendingText="Marking...">
                          Not actionable
                        </SubmitButton>
                      </form>
                    </div>
                  ) : null}
                  {isHighIntentComment ? (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Badge variant="destructive">High intent -- response opportunity</Badge>
                      {selected.party_id ? (
                        <>
                          <form action={createLeadFromInteractionAction.bind(null, businessId, interaction.id)}>
                            <SubmitButton size="sm" variant="outline" pendingText="Creating...">
                              Create Lead
                            </SubmitButton>
                          </form>
                          <form action={createOpportunityFromInteractionAction.bind(null, businessId, interaction.id)}>
                            <SubmitButton size="sm" variant="outline" pendingText="Creating...">
                              Create Opportunity
                            </SubmitButton>
                          </form>
                        </>
                      ) : null}
                      <form action={createTaskFromInteractionAction.bind(null, businessId, interaction.id)}>
                        <SubmitButton size="sm" variant="outline" pendingText="Creating...">
                          Create Task
                        </SubmitButton>
                      </form>
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>

        {aiReplyMode ? (
          <p className="text-xs text-muted-foreground">
            AI replies: {AI_REPLY_MODE_LABELS[aiReplyMode]}
            {autoReply?.status === "requested" ? " -- automatic reply in progress" : null}
            {(autoReply?.status === "skipped" || autoReply?.status === "failed") && autoReply.reason
              ? ` -- not sent automatically: ${AUTO_REPLY_REASON_LABELS[autoReply.reason]}`
              : null}{" "}
            · <Link href={`/${businessSlug}/crm/whatsapp#ai-replies`} className="underline underline-offset-2">Change in settings</Link>
          </p>
        ) : null}
        {selected.primary_channel === "whatsapp" ? (
          whatsAppWindow?.withinWindow ? (
            <>
              <WhatsAppReplyForm
                key={selected.interactions.length}
                action={sendWhatsAppReplyAction.bind(null, businessId, selected.id)}
                checkAction={checkResponseQualityAction.bind(null, businessId, selected.id)}
                suggestedDraft={suggestedReply?.draft || null}
                suggestedDraftSources={suggestedReply?.sources}
                aiDraft={replyDraft}
                draftAction={lastInboundInteraction ? generateReplyDraftAction.bind(null, businessId, lastInboundInteraction.id) : undefined}
              />
              <WhatsAppMediaSendForm key={`media-${selected.interactions.length}`} action={sendWhatsAppMediaAction.bind(null, businessId, selected.id)} />
            </>
          ) : (
            <div className="flex flex-col gap-3 border-t border-border pt-3">
              <p className="text-sm text-muted-foreground">
                This conversation&apos;s 24-hour WhatsApp window has closed
                {whatsAppWindow?.expiresAt ? ` (closed ${formatDateTime(whatsAppWindow.expiresAt)})` : ""} -- a free-form reply can&apos;t be
                sent, but a pre-approved template can.
              </p>
              <WhatsAppTemplateSendForm
                key={selected.interactions.length}
                templates={whatsAppTemplates}
                action={sendWhatsAppTemplateAction.bind(null, businessId, selected.id)}
              />
            </div>
          )
        ) : socialWindow?.kind === "closed" ? (
          <Alert>
            <AlertDescription>
              Meta&apos;s time limit for replying here has passed: 24 hours after the customer&apos;s last message
              {selected.primary_channel === "instagram" ? ", or one private reply within 7 days of a comment" : ""}. You can reply again when they next message.
            </AlertDescription>
          </Alert>
        ) : socialWindow ? (
          <WhatsAppReplyForm
            key={selected.interactions.length}
            action={sendSocialReplyAction.bind(null, businessId, selected.id)}
            checkAction={checkResponseQualityAction.bind(null, businessId, selected.id)}
            placeholder={
              socialWindow.kind === "private_reply"
                ? "Reply privately to their comment. Meta allows one message..."
                : `Type ${selected.primary_channel === "instagram" ? "an Instagram" : "a Messenger"} reply...`
            }
          />
        ) : null}
      </CardContent>
    </Card>
  ) : (
    <EmptyState icon={MessageCircle} message="Select a conversation to see its details." />
  );

  // Each of filterBar/list/detail is rendered exactly once below (never referenced
  // twice) -- both because that's simply correct, and because `detail`/the filter form
  // contain fixed `id`s (NativeSelect ids, the assign form's `assignOwnerId`) that would
  // collide if the same block were mounted twice at once (e.g. one copy for mobile, one
  // for desktop, both hidden/shown by Tailwind responsive classes rather than genuinely
  // absent). Visibility per breakpoint is controlled by wrapping each single instance in
  // its own `hidden md:block`/no-class toggle instead.
  const isViewingConversation = Boolean(search.conversationId);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Conversations</h1>
          <p className="mt-1 text-sm text-muted-foreground">{business.name}&apos;s unified inbox across every channel.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <ExportMenu exportId="crm.conversations" businessSlug={businessSlug} params={search} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-[240px_minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className={isViewingConversation ? "hidden md:block" : ""}>{filterBar}</div>
        <div className={isViewingConversation ? "hidden md:block" : ""}>{list}</div>
        <div className={isViewingConversation ? "" : "hidden md:block"}>
          {isViewingConversation ? (
            <Link href={conversationHref(businessSlug, activeFilterParams)} className="mb-3 block text-sm text-muted-foreground hover:underline md:hidden">
              &larr; Back to conversations
            </Link>
          ) : null}
          {detail}
        </div>
      </div>
    </div>
  );
}
