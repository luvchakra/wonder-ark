import Link from "@cofounderai/core/navigation/link";
import { notFound, redirect } from "next/navigation";
import { resolveBusinessIdBySlug } from "@cofounderai/core/businesses/resolve";
import { Button } from "@cofounderai/core/ui/button";
import { Fold } from "@cofounderai/core/ui/fold";
import { Input } from "@cofounderai/core/ui/input";
import { AiActionForm } from "@cofounderai/module-discovery/components/ai/ai-action-form";
import { ActivateButton } from "@cofounderai/module-discovery/components/campaigns/activate-button";
import { TemplateList, activateLines } from "@cofounderai/module-discovery/components/campaigns/campaign-parts";
import { MailboxBanner } from "@cofounderai/module-discovery/components/campaigns/mailbox-banner";
import { MailboxForm } from "@cofounderai/module-discovery/components/campaigns/mailbox-form";
import { EmailLookForm } from "@cofounderai/module-discovery/components/campaigns/email-look-form";
import { CampaignPreviewView } from "@cofounderai/module-discovery/components/campaigns/preview-parts";
import { ConfirmProfile, LaunchSteps, approvedLine } from "@cofounderai/module-discovery/components/launch/launch-parts";
import { LaunchRunner } from "@cofounderai/module-discovery/components/launch/launch-runner";
import { SwitchBuyers } from "@cofounderai/module-discovery/components/launch/switch-buyers";
import { SuggestionReviewList } from "@cofounderai/module-discovery/components/prospects/suggestion-review-list";
import { getAiApprovalMode } from "@cofounderai/module-discovery/lib/ai-approval/queries";
import { getCampaignResults } from "@cofounderai/module-discovery/lib/campaigns/campaigns";
import { MAILBOX_DAILY_LIMIT_DEFAULT, getSenderMailbox } from "@cofounderai/module-discovery/lib/campaigns/mailbox";
import { buildCampaignPreview } from "@cofounderai/module-discovery/lib/campaigns/preview";
import { CAMPAIGN_STATUS_LABEL, dailyCheckIn } from "@cofounderai/module-discovery/lib/campaigns/types";
import { audienceTypeOf } from "@cofounderai/module-discovery/lib/icp/audience";
import { loadLaunch, type LaunchState } from "@cofounderai/module-discovery/lib/launch/launch";
import { listProspectSuggestions } from "@cofounderai/module-discovery/lib/prospects/queries";
import { disconnectMailboxAction, rewriteMessageAction, saveEmailLookAction, saveTemplateAction, sendTestAction } from "../../[productId]/campaigns/actions";
import {
  addCompanyAction,
  advanceLaunchAction,
  chooseCompaniesAction,
  confirmLaunchAction,
  connectMailboxAction,
  searchAgainAction,
  startCampaignAction,
} from "../actions";
import { switchBuyersAction } from "../people-actions";

/**
 * DISC-LAUNCH-P0-01.1: from a website address to a running campaign.
 *
 * Planned before markup (docs/design/claude-ui-design-rules.md): one page, one question at a
 * time, one primary action for it. What shows is worked out from the offering's own rows
 * (`launchStage`), so it can be left and picked up again at any point.
 *
 *   read, customer, write   the app works; nothing to press (Continue after a reload)
 *   confirm                 Looks right, find companies   (3 fields, filled in)
 *   choose                  Write to these companies      (a tick per company)
 *   start, no mailbox       Connect                       (address and password)
 *   start                   Start sending                 (the real emails above it)
 *   running                 Open prospects
 *
 * Each email can be edited or written again here. Everything finer (schedule, audience, definitions) stays on the offering's pages,
 * one link away.
 */
type Query = { go?: string; choose?: string; note?: string; step?: string; n?: string };

export default async function StartPage({
  params,
  searchParams,
}: {
  params: Promise<{ businessSlug: string; productId: string }>;
  searchParams: Promise<Query>;
}) {
  const { businessSlug, productId } = await params;
  const query = await searchParams;
  const businessId = await resolveBusinessIdBySlug(businessSlug);
  if (!businessId) notFound();
  const state = await loadLaunch(productId);
  if (!state || state.product.business_id !== businessId) notFound();
  const offeringPath = `/${businessSlug}/discovery/offerings/${productId}`;
  const path = `/${businessSlug}/discovery/offerings/start/${productId}`;
  // Campaign emails go to companies. Once its website is read, an offering sold to consumers
  // goes on with people signing up (DISC-LAUNCH-P0-02.1).
  if (audienceTypeOf(state.product) === "consumer" && state.product.product_profile) redirect(`${path}/people${query.go === "1" ? "?go=1" : ""}`);
  const choosing = state.stage === "choose" || (query.choose === "1" && (state.stage === "write" || state.stage === "start"));
  const stage = choosing ? "choose" : state.stage;
  // With "Approve automatically" the search follows without a stop.
  const auto = (stage === "read" || stage === "customer") && (await getAiApprovalMode(businessId)) === "auto";

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h1 className="min-w-0 text-xl font-semibold break-words">Get customers for {state.product.name}</h1>
        <Link href={state.icp ? offeringPath : `/${businessSlug}/discovery/offerings`} className="text-sm font-medium text-primary hover:underline">
          {state.icp ? "All options" : "Back"}
        </Link>
      </div>
      <LaunchSteps stage={stage} />
      {query.note && stage === "choose" ? (
        <p role="status" className="rounded-md border bg-muted p-3 text-sm">
          {query.note.slice(0, 500)}
        </p>
      ) : null}

      {stage === "read" || stage === "customer" ? (
        <LaunchRunner
          key="read"
          steps={[
            { stage: "read", label: `Reading ${state.product.website ?? "the website"}` },
            { stage: "customer", label: "Working out who buys it" },
            ...(auto ? [{ stage: "confirm" as const, label: "Finding companies" }] : []),
          ]}
          stage={stage}
          autoStart={query.go === "1"}
          path={path}
          advance={advanceLaunchAction.bind(null, productId)}
        />
      ) : null}

      {stage === "write" ? (
        <LaunchRunner
          key="write"
          steps={[{ stage: "write", label: `Writing the emails to ${state.approved.length} ${state.approved.length === 1 ? "company" : "companies"}` }]}
          stage={stage}
          autoStart={query.go === "1"}
          path={path}
          advance={advanceLaunchAction.bind(null, productId)}
        />
      ) : null}

      {stage === "confirm" && state.product.product_profile && state.icp ? (
        <>
          <ConfirmProfile
            name={state.product.name}
            website={state.product.website ?? "your website"}
            profile={state.product.product_profile}
            icp={state.icp}
            action={confirmLaunchAction.bind(null, businessId, productId)}
          />
          {audienceTypeOf(state.product) === "business" ? (
            <SwitchBuyers label="It sells to consumers instead" action={switchBuyersAction.bind(null, businessId, productId, "consumer")} />
          ) : null}
        </>
      ) : null}

      {stage === "choose" ? <Choose businessId={businessId} state={state} path={path} offeringPath={offeringPath} /> : null}
      {stage === "start" ? <Start businessId={businessId} state={state} path={path} offeringPath={offeringPath} query={query} /> : null}
      {stage === "running" ? <Running businessId={businessId} state={state} path={path} offeringPath={offeringPath} /> : null}
    </main>
  );
}

async function Choose({ businessId, state, path, offeringPath }: { businessId: string; state: LaunchState; path: string; offeringPath: string }) {
  const suggestions = (await listProspectSuggestions(state.workspace.id)).filter((s) => (s.kind ?? "company") === "company");
  const productId = state.product.id;
  const chosen = approvedLine(state.approved);
  // Shown over a later stage (`?choose=1`), there are emails to go on to; otherwise nobody
  // chosen so far can be emailed.
  const canWrite = state.stage !== "choose";
  return (
    <div className="flex flex-col gap-5">
      {chosen ? (
        <p className="text-sm">
          {chosen}{" "}
          <Link href={`${offeringPath}/prospects`} className="font-medium text-primary hover:underline">
            {canWrite ? "See them" : "Add addresses"}
          </Link>
        </p>
      ) : null}
      {suggestions.length > 0 ? (
        <SuggestionReviewList
          title="Companies likely to buy"
          suggestions={suggestions}
          approveAction={chooseCompaniesAction.bind(null, businessId, productId)}
          approveLabel="Write to these companies"
          approvePending="Finding their email addresses..."
        />
      ) : (
        <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
          <p>No more companies are waiting for you to choose from.</p>
          {canWrite ? (
            <Button asChild size="sm">
              <Link href={`${path}?go=1`}>Go on to the emails</Link>
            </Button>
          ) : (
            <AiActionForm action={searchAgainAction.bind(null, businessId, productId)} buttonLabel="Search again" pendingText="Finding companies..." />
          )}
        </div>
      )}
      <Fold label="Add a company you know">
        <AiActionForm
          action={addCompanyAction.bind(null, businessId, productId)}
          buttonLabel="Add"
          pendingText="Reading its website..."
          formClassName="flex w-full flex-col gap-2 sm:flex-row"
          wrapperClassName="flex flex-col gap-2"
          buttonProps={{ variant: "outline" }}
        >
          <Input name="website" aria-label="The company's website" placeholder="theircompany.com" inputMode="url" autoCapitalize="none" required className="sm:w-72" />
        </AiActionForm>
      </Fold>
    </div>
  );
}

async function Start({ businessId, state, path, offeringPath, query }: { businessId: string; state: LaunchState; path: string; offeringPath: string; query: Query }) {
  const productId = state.product.id;
  const detail = state.campaign!;
  const { campaign, steps, templates } = detail;
  const mailbox = await getSenderMailbox(state.workspace.id);
  const campaignPath = `${offeringPath}/campaigns/${campaign.id}`;
  const chosen = approvedLine(state.approved);
  const saveText = (templateId: string) => saveTemplateAction.bind(null, businessId, productId, campaign.id, templateId);
  const rewriteText = (templateId: string) => rewriteMessageAction.bind(null, businessId, productId, campaign.id, templateId);
  const disconnect = disconnectMailboxAction.bind(null, businessId, productId, state.workspace.id);
  const look = (
    <Fold label="Logo and colour" className="data-[state=open]:w-full">
      <EmailLookForm
        logoUrl={state.product.email_logo_url ?? null}
        color={state.product.email_color ?? null}
        action={saveEmailLookAction.bind(null, businessId, productId, state.workspace.id, campaign.id)}
      />
    </Fold>
  );
  const summary = (
    <p className="text-sm">
      {chosen}{" "}
      <Link href={`${path}?choose=1`} className="font-medium text-primary hover:underline">
        Add more
      </Link>
    </p>
  );

  if (mailbox?.status !== "verified") {
    return (
      <div className="flex flex-col gap-5">
        <section aria-labelledby="mailbox-heading" className="flex flex-col gap-3 rounded-xl border bg-card p-5">
          <h2 id="mailbox-heading" className="text-base font-medium">
            Your emails are written. Connect the mailbox to send them from.
          </h2>
          <MailboxForm
            mailbox={mailbox}
            action={connectMailboxAction.bind(null, businessId, productId, state.workspace.id, campaign.id)}
            defaultLimit={MAILBOX_DAILY_LIMIT_DEFAULT}
          />
          <MailboxBanner businessId={businessId} workspaceId={state.workspace.id} mailbox={mailbox} action={disconnect} />
        </section>
        {summary}
        {look}
        <Fold label="Read and edit the emails">
          <TemplateList steps={steps} templates={templates} editable saveAction={saveText} rewriteAction={rewriteText} />
        </Fold>
      </div>
    );
  }

  const result = await buildCampaignPreview(campaign.id, { step: Number(query.step) || undefined, index: Number(query.n) || undefined });
  if (result.status !== "ready") {
    return <p className="rounded-md border border-dashed px-3 py-2 text-sm">{result.message}</p>;
  }
  const check = dailyCheckIn(campaign);
  return (
    <div className="flex flex-col gap-5">
      <MailboxBanner businessId={businessId} workspaceId={state.workspace.id} mailbox={mailbox} action={disconnect} />
      {summary}
      {look}
      {check.inHours ? null : (
        <p role="status" className="rounded-md border bg-card p-3 text-sm">
          Emails are sent at the daily check, {check.time} in {campaign.timezone}, which is outside the sending hours ({campaign.send_from_hour}:00 to {campaign.send_to_hour}:00). Change
          them under Schedule in{" "}
          <Link href={campaignPath} className="font-medium text-primary hover:underline">
            the campaign
          </Link>
          , or nothing will be sent.
        </p>
      )}
      <CampaignPreviewView
        preview={result.preview}
        campaignPath={path}
        testAction={(segment, step, index) => sendTestAction.bind(null, campaign.id, segment, step, index)}
        saveAction={saveText}
        rewriteAction={rewriteText}
        footer={
          <ActivateButton
            label="Start sending"
            title="Start sending these emails?"
            action={startCampaignAction.bind(null, businessId, productId, campaign.id)}
            lines={activateLines({ campaign, wouldEnrol: result.preview.audience, mailbox, steps })}
          />
        }
      />
    </div>
  );
}

async function Running({ businessId, state, path, offeringPath }: { businessId: string; state: LaunchState; path: string; offeringPath: string }) {
  const { campaign } = state.campaign!;
  const [results, mailbox] = await Promise.all([getCampaignResults(campaign.id), getSenderMailbox(state.workspace.id)]);
  const counts = [
    ["Companies", results.enrolled],
    ["Emails sent", results.sent],
    ["Replies", results.replied],
  ] as const;
  return (
    <div className="flex flex-col gap-5">
      <MailboxBanner businessId={businessId} workspaceId={state.workspace.id} mailbox={mailbox} action={disconnectMailboxAction.bind(null, businessId, state.product.id, state.workspace.id)} />
      <section aria-labelledby="running-heading" className="flex flex-col gap-4 rounded-xl border bg-card p-5">
        <h2 id="running-heading" className="text-base font-medium">
          {campaign.status === "active" ? "Your campaign is running" : `Campaign: ${CAMPAIGN_STATUS_LABEL[campaign.status].toLowerCase()}`}
        </h2>
        {campaign.status === "paused" && campaign.pause_reason ? <p className="text-sm text-muted-foreground">{campaign.pause_reason}</p> : null}
        <dl className="grid grid-cols-3 gap-3">
          {counts.map(([label, value]) => (
            <div key={label} className="flex flex-col-reverse">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap items-center gap-4">
          <Button asChild size="sm">
            <Link href={`${offeringPath}/prospects`}>Open prospects and replies</Link>
          </Button>
          <Link href={`${offeringPath}/campaigns/${campaign.id}`} className="text-sm font-medium text-primary hover:underline">
            {campaign.status === "active" ? "Pause or change it" : "Open the campaign"}
          </Link>
          {audienceTypeOf(state.product) === "both" ? (
            <Link href={`${path}/people`} className="text-sm font-medium text-primary hover:underline">
              Reach consumers too
            </Link>
          ) : null}
        </div>
      </section>
    </div>
  );
}
