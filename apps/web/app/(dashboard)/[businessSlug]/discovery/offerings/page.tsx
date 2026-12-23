import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { resolveBusinessIdBySlug } from "@cofounderai/core/businesses/resolve";
import { getBusiness, getWorkspaceForProduct, listProducts } from "@cofounderai/module-discovery/lib/tenancy/queries";
import { getProspectCounts } from "@cofounderai/module-discovery/lib/prospects/queries";
import { WebsiteBox } from "@cofounderai/module-discovery/components/launch/website-box";
import { launchProgressOf } from "@cofounderai/module-discovery/lib/launch/launch";
import { resumesInLaunch } from "@cofounderai/module-discovery/lib/launch/stage";
import { startFromWebsiteAction } from "./start/actions";

/**
 * PLATFORM-NAV-P0-03.3 (owner, 2026-11-29): where the Acquisition menu opens. The
 * business's offerings, one card each, for the person to choose which to work on; the
 * menu no longer jumps into the one last opened. Only what is needed to choose: the name
 * and how many prospects it has, counted from its own rows. Adding and editing offerings
 * stays on the Business page, linked below.
 *
 * DISC-LAUNCH-P0-01.1 (owner, 2026-12-23): it starts with one field, a website address,
 * which leads to a running campaign (`start/[productId]`). An offering whose flow isn't
 * finished opens there; with no offering yet the field is the whole page.
 */
export default async function OfferingsPage({ params }: { params: Promise<{ businessSlug: string }> }) {
  const { businessSlug } = await params;
  const businessId = await resolveBusinessIdBySlug(businessSlug);
  if (!businessId) notFound();
  const [offerings, business] = await Promise.all([listProducts(businessId), getBusiness(businessId)]);

  // Archived offerings are managed on the Business page; here are the ones to work on.
  const open = offerings.filter((offering) => offering.status !== "archived");
  const rows = await Promise.all(
    open.map(async (offering) => {
      const workspace = await getWorkspaceForProduct(offering.id);
      const counts = workspace ? await getProspectCounts(workspace.id) : null;
      return { offering, workspaceId: workspace?.id ?? null, prospects: counts?.total ?? 0 };
    }),
  );
  const progress = await launchProgressOf(rows.flatMap((row) => (row.workspaceId ? [row.workspaceId] : [])));
  const root = `/${businessSlug}/discovery/offerings`;
  const cards = rows.map(({ offering, workspaceId, prospects }) => {
    const at = workspaceId ? progress.get(workspaceId) : undefined;
    const unfinished = Boolean(at) && offering.audience_type !== "consumer" && resumesInLaunch({ website: offering.website, ...at! });
    return { offering, prospects, unfinished, href: unfinished ? `${root}/start/${offering.id}` : `${root}/${offering.id}` };
  });
  // The business's own site, until it has an offering for it.
  const ownWebsite = offerings.length === 0 ? (business?.website ?? "") : "";

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4">
      <WebsiteBox action={startFromWebsiteAction.bind(null, businessId)} defaultWebsite={ownWebsite} />
      {offerings.length === 0 ? null : <h2 className="mt-2 text-base font-medium">Choose an offering</h2>}
      {offerings.length === 0 ? null : rows.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">Every offering is archived.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {cards.map(({ offering, prospects, unfinished, href }) => (
            <li key={offering.id}>
              <Link
                href={href}
                className="flex min-w-0 items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3.5 transition-colors hover:border-primary hover:bg-accent/40"
              >
                <span className="min-w-0">
                  <span className="block font-medium break-words">{offering.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {prospects === 1 ? "1 prospect" : `${prospects} prospects`}
                    {offering.status === "inactive" ? " · Inactive" : ""}
                    {unfinished ? " · Not finished, carry on" : ""}
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Link href={`/${businessSlug}/business#offerings`} className="self-start text-sm font-medium text-primary hover:underline">
        {offerings.length === 0 ? "Add an offering by hand instead" : "Add or edit offerings"}
      </Link>
    </main>
  );
}
