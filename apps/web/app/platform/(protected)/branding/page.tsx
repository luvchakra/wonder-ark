import { getPlatformBranding, getPlatformBrandingDraft } from "@cofounderai/core/admin/platform-branding";
import { formatDateTime } from "@cofounderai/core/lib/format";
import { PlatformImpactBanner } from "../../impact-banner";
import { BrandingForm } from "./branding-form";
import { PublishControls } from "./publish-controls";

/**
 * Platform admin → Branding (PLATFORM-P0-03.1/03.3/03.5, extended by BRAND-14): the one
 * place the product's name, logo, colours and contact details are set. Saving keeps a
 * draft; Publish changes every screen, email, export and prompt at once (lib/brand.ts says
 * how they read it).
 *
 * What can't follow is listed in docs/DESIGN.md ("Branding from the admin portal").
 */
export default async function PlatformBrandingPage() {
  const [branding, draft] = await Promise.all([getPlatformBranding(), getPlatformBrandingDraft()]);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Branding</h1>
        <p className="text-sm text-zinc-400">
          The name, logo and colors used everywhere in the app and its emails.
        </p>
        <p className="mt-1 text-xs text-zinc-500">Last published {formatDateTime(branding.updatedAt)}.</p>
      </div>
      <PlatformImpactBanner />
      <PublishControls hasDraft={draft.hasDraft} draftUpdatedAt={draft.draftUpdatedAt} showPreviewLink />
      <BrandingForm values={draft.values} />
    </div>
  );
}
