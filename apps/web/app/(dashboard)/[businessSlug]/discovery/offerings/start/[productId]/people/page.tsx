import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { resolveBusinessIdBySlug } from "@cofounderai/core/businesses/resolve";
import { Fold } from "@cofounderai/core/ui/fold";
import { AiActionForm } from "@cofounderai/module-discovery/components/ai/ai-action-form";
import { StepList } from "@cofounderai/module-discovery/components/launch/launch-parts";
import { LaunchRunner } from "@cofounderai/module-discovery/components/launch/launch-runner";
import { ConfirmPeople, PlaceList, PostList, SignupSummary } from "@cofounderai/module-discovery/components/launch/people-parts";
import { SwitchBuyers } from "@cofounderai/module-discovery/components/launch/switch-buyers";
import { SuggestionReviewList } from "@cofounderai/module-discovery/components/prospects/suggestion-review-list";
import { audienceTypeOf } from "@cofounderai/module-discovery/lib/icp/audience";
import { MAX_PLACES_AT_ONCE, loadPeople, loadShare, type PeopleState } from "@cofounderai/module-discovery/lib/launch/people";
import { PEOPLE_STEPS, peopleStepIndex, signupLineFrom } from "@cofounderai/module-discovery/lib/launch/people-stage";
import { listProspectSuggestions } from "@cofounderai/module-discovery/lib/prospects/queries";
import { mailboxSettingsHref } from "@/lib/mailbox-settings";
import { advancePeopleAction, choosePlacesAction, confirmPeopleAction, findPlacesAction, switchBuyersAction, writePlaceAction } from "../../people-actions";

/**
 * DISC-LAUNCH-P0-02.1: from a website address to people signing up, for an offering sold to
 * consumers. The first step (reading the site) is the page above; this one follows it.
 *
 * Planned before markup (docs/design/claude-ui-design-rules.md): one question at a time.
 *
 *   customer, write   the app works; nothing to press (Continue after a reload)
 *   confirm           Looks right, open my sign-up page   (4 fields, filled in)
 *   share             one action on each post and place; the numbers above them
 */
export default async function PeoplePage({
  params,
  searchParams,
}: {
  params: Promise<{ businessSlug: string; productId: string }>;
  searchParams: Promise<{ go?: string; note?: string }>;
}) {
  const { businessSlug, productId } = await params;
  const query = await searchParams;
  const businessId = await resolveBusinessIdBySlug(businessSlug);
  if (!businessId) notFound();
  const state = await loadPeople(productId);
  if (!state || state.product.business_id !== businessId) notFound();
  const start = `/${businessSlug}/discovery/offerings/start/${productId}`;
  // Companies only, or the website isn't read yet: both belong to the page above.
  if (audienceTypeOf(state.product) === "business" || !state.product.product_profile) redirect(start);

  const offeringPath = `/${businessSlug}/discovery/offerings/${productId}`;
  const path = `${start}/people`;
  const { stage, product, icp, idealUser } = state;

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h1 className="min-w-0 text-xl font-semibold break-words">Get customers for {product.name}</h1>
        <Link href={icp ? offeringPath : `/${businessSlug}/discovery/offerings`} className="text-sm font-medium text-primary hover:underline">
          {icp ? "All options" : "Back"}
        </Link>
      </div>
      <StepList steps={PEOPLE_STEPS} at={peopleStepIndex(stage)} />
      {query.note && stage === "share" ? (
        <p role="status" className="rounded-md border bg-muted p-3 text-sm">
          {query.note.slice(0, 500)}
        </p>
      ) : null}

      {stage === "customer" || stage === "write" ? (
        <LaunchRunner
          key={stage}
          steps={[stage === "customer" ? { stage, label: "Working out who buys it" } : { stage, label: "Writing posts for you to share" }]}
          stage={stage}
          autoStart={query.go === "1"}
          path={path}
          advance={advancePeopleAction.bind(null, productId)}
        />
      ) : null}

      {stage === "confirm" && icp && idealUser ? (
        <>
          <ConfirmPeople
            name={product.name}
            website={product.website ?? "your website"}
            description={icp.description}
            line={state.page?.value_line ?? signupLineFrom(product.product_profile?.description)}
            user={idealUser}
            places={icp.geographies}
            action={confirmPeopleAction.bind(null, businessId, productId)}
          />
          {audienceTypeOf(product) === "consumer" ? <SwitchBuyers label="It sells to companies instead" action={switchBuyersAction.bind(null, businessId, productId, "business")} /> : null}
        </>
      ) : null}

      {stage === "share" ? <Share businessId={businessId} businessSlug={businessSlug} state={state} offeringPath={offeringPath} /> : null}
    </main>
  );
}

async function Share({ businessId, businessSlug, state, offeringPath }: { businessId: string; businessSlug: string; state: PeopleState; offeringPath: string }) {
  const productId = state.product.id;
  const [{ pageUrl, counts, places, canEmail }, suggestions] = await Promise.all([loadShare(state), listProspectSuggestions(state.workspace.id)]);
  const found = suggestions.filter((suggestion) => suggestion.kind === "channel").slice(0, MAX_PLACES_AT_ONCE);
  return (
    <div className="flex flex-col gap-6">
      <SignupSummary pageUrl={pageUrl} counts={counts} peopleHref={`${offeringPath}/prospects?list=people`} canEmail={canEmail} setupHref={mailboxSettingsHref(`/${businessSlug}`, `/${businessSlug}/discovery/offerings/start/${productId}/people`)} />
      <PostList posts={state.posts} pageUrl={pageUrl} counts={counts} editHref={(id) => `/${businessSlug}/discovery/marketing/content/${id}`} />
      {places.length > 0 ? (
        <PlaceList places={places} pageUrl={pageUrl} counts={counts} prospectHref={(id) => `${offeringPath}/prospects/${id}`} writeAction={(id) => writePlaceAction.bind(null, businessId, productId, id)} />
      ) : null}
      {found.length > 0 ? (
        <SuggestionReviewList
          title="More places to reach them"
          suggestions={found}
          approveAction={choosePlacesAction.bind(null, businessId, productId)}
          approveLabel="Write something for these"
          approvePending="Writing..."
        />
      ) : (
        <Fold label="Find places your customers gather">
          <AiActionForm action={findPlacesAction.bind(null, businessId, productId)} buttonLabel="Search" pendingText="Searching..." buttonProps={{ variant: "outline" }} />
        </Fold>
      )}
    </div>
  );
}
