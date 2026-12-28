import { isPublicSignInOpen } from "@cofounderai/core/auth/public-sign-in";
import { loadBrand } from "@cofounderai/core/brand/load";
import type { ReactNode } from "react";
import { Navbar } from "@/components/marketing/navbar";
import { Footer } from "@/components/marketing/footer";

/**
 * The public pages that aren't the landing page itself -- /pricing, /careers, /terms and /privacy.
 * They wear the marketing site's clothes (same theme, navbar and footer as / and /help)
 * and read no tenant data, so the proxy lets them through without a session
 * (core/db/middleware.ts's RESERVED_TOP_SEGMENTS). A signed-in visitor sees them the same
 * way: they are read before signing up and linked from the sign-up form.
 */
export default async function SiteLayout({ children }: { children: ReactNode }) {
  const [signInOpen] = await Promise.all([isPublicSignInOpen(), loadBrand()]);
  return (
    <div className="landing-theme flex min-h-screen flex-col bg-landing-bg text-landing-fg">
      <Navbar signInOpen={signInOpen} />
      <div className="flex flex-1 flex-col">{children}</div>
      <Footer signInOpen={signInOpen} />
    </div>
  );
}
