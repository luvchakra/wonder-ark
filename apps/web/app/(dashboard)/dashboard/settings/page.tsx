import Link from "next/link";
import { redirect } from "next/navigation";
import { Building2, KeyRound, Mail, Receipt, Users } from "lucide-react";
import { getCurrentAccount, listBusinesses } from "@cofounderai/module-discovery/lib/tenancy/queries";
import { listLicensesForBusiness } from "@cofounderai/core/licensing/queries";
import { getHiddenFeaturesByBusiness } from "@cofounderai/core/entitlements/launch-features";
import { getLifecyclePolicy } from "@cofounderai/core/billing/lifecycle-policy";
import { resolveBusinessSlugById } from "@cofounderai/core/businesses/resolve";
import { BusinessStatusButton } from "@cofounderai/module-discovery/components/tenancy/business-status-button";
import { BusinessLicensesExpander } from "@/components/settings/business-licenses-expander";
import { activateModuleAction, cancelModuleAction } from "./licenses/actions";
import { disableBusinessAction, enableBusinessAction } from "./actions";

/**
 * The module-picker's "Admin" shortcut lands here -- business/module configuration only.
 * Account-wide settings (Licenses/Billing/Usage/Profile/Appearance) used to also be
 * listed here under an "Account" section, but that duplicated the avatar menu's own
 * direct links to each of those (sidebar-account-menu.tsx) and Licenses's own quick-link
 * on the Executive Dashboard -- module-level Admin now only surfaces the per-business
 * configs below, which is the one thing this entry point actually adds. API Keys lives
 * at its own business-wide `admin/api-keys` route (moved out from under `/inventory/`
 * this pass -- `core.api_keys` was never actually inventory-specific, see that page's
 * own doc comment), so it's linked unconditionally rather than behind an inventory-
 * license check. Team & Permissions got the same treatment this pass -- it now lives at
 * `admin/team` (moved out from under `/inventory/team`, which no longer exists) and is
 * likewise linked unconditionally rather than gated on the inventory license, since
 * membership and role/permission data span every module, not just inventory's.
 */
export default async function SettingsHubPage() {
  const account = await getCurrentAccount();
  if (!account) redirect("/login");

  const businesses = await listBusinesses(account.id);
  const { featureGraceDays } = await getLifecyclePolicy();
  const licensesByBusiness = await Promise.all(
    businesses.map((business) => listLicensesForBusiness(business.id)),
  );
  const hiddenByBusiness = await getHiddenFeaturesByBusiness(businesses.map((business) => business.id));
  const slugsByBusiness = await Promise.all(
    businesses.map((business) => resolveBusinessSlugById(business.id)),
  );

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 p-4 sm:p-8">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Business Configurations</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Every business configuration, in one place.
        </p>
      </div>

      {businesses.length > 0 ? (
        <section className="flex flex-col gap-2">
          <div className="flex flex-col divide-y rounded-md border">
            {businesses.map((business, i) => {
              const licenses = licensesByBusiness[i] ?? [];
              const modules = new Set(
                licenses.filter((l) => l.status === "active" || l.status === "grace").map((l) => l.module_key),
              );
              const isDisabled = business.disabled_at !== null;
              const businessSlug = slugsByBusiness[i] ?? business.id;
              return (
                <div key={business.id} className="flex flex-col gap-3 p-4 sm:p-5">
                  {/* Header: identity (left) vs. the one destructive/state-changing
                      action (right) -- kept apart from the navigational chips below so
                      "disable this business" never reads as just another quick link. */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-2">
                      <Building2 className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <Link href={`/${businessSlug}`} className="font-medium hover:underline">
                          {business.name}
                        </Link>
                        {isDisabled ? (
                          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                            Disabled
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <BusinessStatusButton
                      businessName={business.name}
                      disabled={isDisabled}
                      disableAction={disableBusinessAction.bind(null, business.id)}
                      enableAction={enableBusinessAction.bind(null, business.id)}
                    />
                  </div>
                  {/* One row of equally-weighted chips -- the per-module quick links
                      first, "Licenses" last as the always-present catch-all (was
                      "Business details", a plain link to the same page the business
                      name above already links to -- Licenses is the thing this row
                      didn't already have a way to reach). */}
                  <div className="flex flex-wrap items-start gap-2 pl-6">
                    <Link
                      href={`/${businessSlug}/admin/users`}
                      className="flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:border-primary hover:text-foreground"
                    >
                      <Users className="size-3" aria-hidden="true" />
                      Users &amp; access
                    </Link>
                    {hiddenByBusiness[business.id]?.includes("business_api_keys") ? null : (
                      <Link
                        href={`/${businessSlug}/admin/api-keys`}
                        className="flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:border-primary hover:text-foreground"
                      >
                        <KeyRound className="size-3" aria-hidden="true" />
                        API keys
                      </Link>
                    )}
                    {modules.has("discovery") ? (
                      <Link
                        href={`/${businessSlug}/admin/mailbox`}
                        className="flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:border-primary hover:text-foreground"
                      >
                        <Mail className="size-3" aria-hidden="true" />
                        Mailbox
                      </Link>
                    ) : null}
                    {modules.has("gst") ? (
                      <Link
                        href={`/${businessSlug}/finance/profile`}
                        className="flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:border-primary hover:text-foreground"
                      >
                        <Receipt className="size-3" aria-hidden="true" />
                        Compliance profile
                      </Link>
                    ) : null}
                    <BusinessLicensesExpander
                      businessId={business.id}
                      businessName={business.name}
                      licenses={licenses}
                      graceDays={featureGraceDays}
                      activateAction={activateModuleAction}
                      cancelAction={cancelModuleAction}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}
    </main>
  );
}
