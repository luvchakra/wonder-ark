import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { resolveBusinessIdBySlug } from "@cofounderai/core/businesses/resolve";
import { hasModule } from "@cofounderai/core/licensing/queries";
import { hasPermission } from "@cofounderai/core/rbac/require-permission";
import { MailboxForm, mailboxStatusLine } from "@cofounderai/module-discovery/components/campaigns/campaign-parts";
import { Breadcrumbs } from "@cofounderai/module-discovery/components/tenancy/breadcrumbs";
import { MAILBOX_DAILY_LIMIT_DEFAULT, getBusinessMailbox } from "@cofounderai/module-discovery/lib/campaigns/mailbox";
import { getBusiness } from "@cofounderai/module-discovery/lib/tenancy/queries";
import { mailboxReturnPath } from "@/lib/mailbox-settings";
import { connectMailboxAction } from "./actions";

export const metadata: Metadata = { title: "Mailbox" };

/**
 * DISC-CAMP-P0-02.5: the one place a business connects the mailbox it sends from. Every
 * offering's campaigns and emails use it, so the address and password are entered once.
 * One form, one action (Connect); a person who came from a campaign goes back to it.
 */
export default async function MailboxPage({
  params,
  searchParams,
}: {
  params: Promise<{ businessSlug: string }>;
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const [{ businessSlug }, query] = await Promise.all([params, searchParams]);
  const businessId = await resolveBusinessIdBySlug(businessSlug);
  if (!businessId || !(await hasModule(businessId, "discovery"))) notFound();
  const business = await getBusiness(businessId);
  if (!business) notFound();

  const [mailbox, canManage] = await Promise.all([getBusinessMailbox(businessId), hasPermission(businessId, "discovery.manage")]);
  const next = mailboxReturnPath(`/${businessSlug}`, typeof query.next === "string" ? query.next : null);

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <Breadcrumbs
        items={[
          { label: "Business", href: `/${businessSlug}/business` },
          { label: "Admin", href: "/dashboard/settings" },
          { label: "Mailbox" },
        ]}
      />
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Mailbox</h1>
        <p className="mt-1 text-sm text-muted-foreground">Connect it once. Discovery sends the emails for all of {business.name}&apos;s offerings from it.</p>
      </div>
      <section className="rounded-xl border bg-card p-5">
        {canManage ? (
          <MailboxForm mailbox={mailbox} action={connectMailboxAction.bind(null, businessId, next)} defaultLimit={MAILBOX_DAILY_LIMIT_DEFAULT} />
        ) : (
          <p className="text-sm">{mailboxStatusLine(mailbox)} You don&apos;t have permission to change it.</p>
        )}
      </section>
      {next && mailbox?.status === "verified" ? (
        <Link href={next} className="self-start text-sm font-medium text-primary hover:underline">
          Go back to where you were
        </Link>
      ) : null}
    </div>
  );
}
