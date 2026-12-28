import { isPublicSignInOpen } from "@cofounderai/core/auth/public-sign-in";
import { loadBrand } from "@cofounderai/core/brand/load";
import { Navbar } from "@/components/marketing/navbar";
import { Hero } from "@/components/marketing/hero";
import { HowItWorks } from "@/components/marketing/how-it-works";
import { Modules } from "@/components/marketing/modules";
import { Faq } from "@/components/marketing/faq";
import { Footer } from "@/components/marketing/footer";

// co-founder-ai's own "/" is its marketing landing page. A signed-in visitor is sent
// straight to their dashboard by the proxy (packages/core/src/db/middleware.ts) before
// this ever renders -- deliberately not decided here, so the page reads nothing at
// request time and is prerendered once at build and served from the CDN.
export default async function Home() {
  const [signInOpen] = await Promise.all([isPublicSignInOpen(), loadBrand()]);
  return (
    <div className="landing-theme flex flex-1 flex-col bg-landing-bg text-landing-fg">
      <Navbar signInOpen={signInOpen} />
      <main>
        <Hero signInOpen={signInOpen} />
        <Modules />
        <HowItWorks />
        <Faq signInOpen={signInOpen} />
      </main>
      <Footer signInOpen={signInOpen} />
    </div>
  );
}
