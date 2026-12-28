import { brandName } from "@cofounderai/core/lib/brand";
import { loadBrand } from "@cofounderai/core/brand/load";
import { getPublicLoginBranding } from "@cofounderai/core/admin/platform-branding";
import { FREE_USE_LINE, PLANS_PUBLISHED } from "@cofounderai/core/billing/free-period";
import { isPublicSignInOpen } from "@cofounderai/core/auth/public-sign-in";
import { getEnabledOAuthProviders } from "@cofounderai/core/auth/oauth-providers";
import { AuthForm } from "@/components/auth/auth-form";
import { signup } from "@/app/(auth)/actions";

export default async function SignupPage() {
  const [branding, providers, signInOpen] = await Promise.all([
    getPublicLoginBranding(),
    getEnabledOAuthProviders(),
    isPublicSignInOpen(),
    loadBrand(),
  ]);
  return (
    <div className="w-full max-w-sm rounded-2xl border border-landing-surface-border bg-landing-surface p-8">
      <h1 className="text-2xl font-semibold text-landing-fg">Let&apos;s find your first customers.</h1>
      <p className="mt-2 text-sm text-landing-muted">
        Create your {brandName()} account and start building your customer pipeline.
      </p>
      <div className="mt-8">
        <AuthForm mode="signup" action={signup} providers={providers} open={signInOpen} />
      </div>
      <p className="mt-6 text-center text-xs text-landing-muted">
        By creating an account, you agree to the{" "}
        <a href={branding.loginTermsUrl || "/terms"} className="underline hover:text-landing-fg">
          Terms of Service
        </a>{" "}
        and{" "}
        <a href={branding.loginPrivacyUrl || "/privacy"} className="underline hover:text-landing-fg">
          Privacy Policy
        </a>
        .
      </p>
      {PLANS_PUBLISHED ? null : <p className="mt-3 text-center text-xs text-landing-muted">{FREE_USE_LINE}</p>}
    </div>
  );
}
