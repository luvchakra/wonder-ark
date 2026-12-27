import { BRAND_LOGO } from "@cofounderai/core/brand/generated/assets";
import { DEFAULT_BRAND, wordmarkParts } from "@cofounderai/core/lib/brand";
import Link from "@cofounderai/core/navigation/link";
import { getPlatformBrandingDraft, type PlatformBrandingValues } from "@cofounderai/core/admin/platform-branding";
import { backgroundStyleFor } from "@/lib/login-branding";
import { Card, CardContent, CardHeader, CardTitle } from "@cofounderai/core/ui/card";
import { PublishControls } from "../publish-controls";

/**
 * PLATFORM-P0-03.5: what the pending draft (or, with none, the published branding) looks
 * like, before anybody else sees it. Pictures of the real screens, not the screens
 * themselves: an admin just looking must not be able to trigger a sign-in from here.
 */
export default async function BrandingPreviewPage() {
  const draft = await getPlatformBrandingDraft();
  const { values } = draft;
  const backgroundStyle = backgroundStyleFor(values.loginBackgroundStyle, values.loginBackgroundValue);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div>
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Preview</h1>
          <Link href="/platform/branding" className="text-sm text-zinc-400 hover:text-zinc-100">
            ← Back to edit
          </Link>
        </div>
        <p className="text-sm text-zinc-400">
          {draft.hasDraft
            ? "This is your draft. Nobody else sees it until you publish."
            : "There is no draft. This is what everyone sees now."}
        </p>
      </div>

      <PublishControls hasDraft={draft.hasDraft} draftUpdatedAt={draft.draftUpdatedAt} showPreviewLink={false} />

      <Card className="border-zinc-800 bg-zinc-900 text-zinc-50">
        <CardHeader>
          <CardTitle className="text-sm font-semibold text-zinc-200">Sign-in page</CardTitle>
        </CardHeader>
        <CardContent>
          <div
            className="landing-theme overflow-hidden rounded-xl border border-zinc-800 bg-landing-bg"
            style={backgroundStyle}
          >
            <div className="flex items-center justify-between px-6 py-5">
              <span className="flex items-center gap-2 text-lg font-semibold tracking-tight text-landing-fg">
                <DraftLogo values={values} />
              </span>
              <span className="text-xs text-landing-muted">Log in · Sign up</span>
            </div>
            <div className="flex items-center justify-center px-6 pb-12">
              <div className="w-full max-w-sm rounded-2xl border border-landing-surface-border bg-landing-surface p-8">
                <h2 className="text-2xl font-semibold text-landing-fg">
                  {values.loginHeadline || "Welcome back, Founder."}
                </h2>
                <p className="mt-2 text-sm text-landing-muted">
                  {values.loginSupportText || "Your next customer is waiting."}
                </p>
                <div className="mt-8 flex flex-col gap-3" aria-hidden="true">
                  <div className="h-9 rounded-md border border-landing-surface-border bg-landing-bg/40" />
                  <div className="h-9 rounded-md border border-landing-surface-border bg-landing-bg/40" />
                  <div className="h-9 rounded-md" style={{ backgroundColor: values.primaryColor }} />
                </div>
                {/* Always shown, like the live login page: an unset URL falls back to the
                 * platform's own /terms or /privacy page rather than hiding the link. */}
                <p className="mt-6 text-center text-xs text-landing-muted">
                  <span className="underline">Terms</span>
                  {" · "}
                  <span className="underline">Privacy</span>
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="border-zinc-800 bg-zinc-900 text-zinc-50">
        <CardHeader>
          <CardTitle className="text-sm font-semibold text-zinc-200">Menu, button and email</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-4 rounded-xl p-5" style={{ backgroundColor: values.secondaryColor || DEFAULT_BRAND.secondaryColor }}>
            <div className="flex items-center gap-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element -- an uploaded picture, known only at run time */}
              <img src={values.faviconUrl || BRAND_LOGO.markOnDark.src} alt="" className="h-6 w-auto" />
              <DraftName values={values} className="text-lg font-bold tracking-tight text-white" />
            </div>
            <span className="self-start rounded-lg px-4 py-2 text-sm font-medium text-white" style={{ backgroundColor: values.primaryColor }}>
              A button
            </span>
          </div>
          <div className="flex flex-col gap-3 rounded-xl bg-white p-5">
            <DraftLogo values={values} />
            <p className="text-base font-bold" style={{ color: values.secondaryColor || DEFAULT_BRAND.secondaryColor }}>
              You&apos;re invited
            </p>
            <span className="self-start rounded-md px-4 py-2 text-sm font-semibold text-white" style={{ backgroundColor: values.primaryColor }}>
              Accept the invitation
            </span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function DraftName({ values, className }: { values: PlatformBrandingValues; className?: string }) {
  const [first, last] = wordmarkParts(values.platformName);
  return (
    <span className={className}>
      {first}
      <span style={{ color: values.accentColor || DEFAULT_BRAND.accentColor }}>{last}</span>
    </span>
  );
}

function DraftLogo({ values }: { values: PlatformBrandingValues }) {
  return values.logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element -- an uploaded picture, known only at run time
    <img src={values.logoUrl} alt={values.platformName} className="h-10 w-auto self-start object-contain" />
  ) : (
    <DraftName values={values} className="text-2xl font-bold tracking-tight" />
  );
}
