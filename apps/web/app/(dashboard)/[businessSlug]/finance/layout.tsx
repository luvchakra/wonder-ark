import { moduleMetadata } from "@cofounderai/core/brand/identity";
import { notFound } from "next/navigation";
import { resolveBusinessIdBySlug } from "@cofounderai/core/businesses/resolve";
import type { ReactNode } from "react";
import { getBusiness } from "@cofounderai/module-gst/lib/tenancy/queries";
import { getEffectiveComplianceProfile } from "@cofounderai/module-gst/lib/compliance/queries";
import { isCountrySupported } from "@cofounderai/module-gst/lib/compliance/countries";
import { hasPermission } from "@cofounderai/core/rbac/require-permission";
import { Breadcrumbs } from "@cofounderai/module-discovery/components/tenancy/breadcrumbs";
import { CountryBar } from "@cofounderai/module-gst/components/compliance/country-bar";
import { UnsupportedCountryNotice } from "@cofounderai/module-gst/components/compliance/unsupported-country-notice";
import { moduleRegistry } from "@cofounderai/module-registry";
import { setComplianceCountryAction, setComplianceRegimeAction } from "./actions";

/** BRAND-07: "Finance | WonderArk" in the browser tab. Absolute, with the template
 * re-declared: a plain title here would stop the root "%s | WonderArk" template from
 * reaching the pages below. */
export const generateMetadata = moduleMetadata("Finance");

const MODULE_NAME = moduleRegistry.find((m) => m.key === "gst")?.name ?? "Finance";

/** Item #19 of a UX pass: this had drifted from inventory/layout.tsx's fixed, generic
 * "Business > [module]" trail (no "Control Center" crumb, no per-instance business
 * name) -- same fix, same reasoning, one per module rather than duplicated across
 * gst's 4 leaf pages. */
export default async function GstLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ businessSlug: string }>;
}) {
  const { businessSlug } = await params;
  const businessId = await resolveBusinessIdBySlug(businessSlug);
  if (!businessId) notFound();
  const [business, profile, canEdit] = await Promise.all([
    getBusiness(businessId),
    getEffectiveComplianceProfile(businessId),
    hasPermission(businessId, "settings.manage"),
  ]);
  if (!business) notFound();

  return (
    <div className="flex flex-col gap-6">
      <Breadcrumbs
        items={[
          { label: "Business", href: `/${businessSlug}/business` },
          { label: MODULE_NAME },
        ]}
      />
      <CountryBar
        profile={profile}
        canEdit={canEdit}
        countryAction={setComplianceCountryAction.bind(null, businessId)}
        regimeAction={setComplianceRegimeAction.bind(null, businessId)}
      />
      {isCountrySupported(profile.country) ? children : <UnsupportedCountryNotice countryCode={profile.country} />}
    </div>
  );
}
