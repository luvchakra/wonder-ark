import type { Metadata } from "next";
import { brandName } from "@cofounderai/core/lib/brand";
import { loadBrand } from "@cofounderai/core/brand/load";
import { isPilotInviteOpen } from "@cofounderai/core/auth/pilot-access";
import { getEnabledOAuthProviders } from "@cofounderai/core/auth/oauth-providers";
import Link from "@cofounderai/core/navigation/link";
import { PilotForm } from "@/components/auth/pilot-form";
import { joinAsPilot } from "@/app/(auth)/actions";

export const dynamic = "force-dynamic";
/** The address is the invitation: keep it out of search results and other sites' logs. */
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "same-origin" };

/** PLATFORM-P1-21.3: where a pilot invite link lands. The page only says whether the link is
 * good; joinAsPilot and the database check it again. */
export default async function PilotInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [open, providers] = await Promise.all([isPilotInviteOpen(token), getEnabledOAuthProviders(), loadBrand()]);
  return (
    <div className="w-full max-w-sm rounded-2xl border border-landing-surface-border bg-landing-surface p-8">
      <h1 className="text-2xl font-semibold text-landing-fg">{open ? "You're invited to the pilot" : "This invite link doesn't work any more"}</h1>
      <p className="mt-2 text-sm text-landing-muted">
        {open ? `Create your ${brandName()} account to start using it before everyone else.` : "Ask the person who sent it for a new one."}
      </p>
      {open ? (
        <>
          <div className="mt-8">
            <PilotForm action={joinAsPilot.bind(null, token)} providers={providers} />
          </div>
          <p className="mt-6 text-center text-xs text-landing-muted">
            By creating an account, you agree to the{" "}
            <Link href="/terms" className="underline hover:text-landing-fg">
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link href="/privacy" className="underline hover:text-landing-fg">
              Privacy Policy
            </Link>
            .
          </p>
        </>
      ) : (
        <p className="mt-6 text-sm">
          <Link href="/login?access=1" className="underline underline-offset-4">
            Already joined? Log in
          </Link>
        </p>
      )}
    </div>
  );
}
