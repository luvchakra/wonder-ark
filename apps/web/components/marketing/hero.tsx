import Image from "next/image";
import { brand, brandName } from "@cofounderai/core/lib/brand";
import { LandingButton } from "./landing-button";
import { ShowInterestCta } from "./show-interest";
import { FadeIn } from "./fade-in";
import { Parallax } from "./parallax";

export function Hero() {
  return (
    <section id="product" className="relative overflow-hidden px-6 pt-16 pb-20 sm:pt-24 sm:pb-28">
      <div className="landing-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,black,transparent)]" />
      <div className="relative mx-auto flex max-w-4xl flex-col items-center text-center">
        <FadeIn>
          <p className="text-xs font-semibold tracking-[0.2em] text-landing-accent uppercase">
            {brand().tagline}
          </p>
          <h1 className="mt-4 text-balance text-4xl font-semibold tracking-tight text-landing-fg sm:text-6xl">
            One login. Every part of your business. Zero duplicate data.
          </h1>
        </FadeIn>
        <FadeIn delayMs={100}>
          <p className="mt-6 max-w-2xl text-balance text-lg text-landing-muted">
            {brandName()} replaces the pile of disconnected apps a growing business ends up
            with — customer discovery, inventory, field service, a
            shared inbox, and accounting with GST — with one portal where every module
            already knows your customers, your items, and your team.
          </p>
        </FadeIn>
        <FadeIn delayMs={200}>
          <div className="mt-8 flex flex-col items-center gap-4 sm:flex-row">
            <LandingButton href="/signup" size="lg">
              Start Free
            </LandingButton>
            <LandingButton href="#modules" variant="secondary" size="lg">
              Explore the Modules
            </LandingButton>
          </div>
        </FadeIn>
        <FadeIn delayMs={300}>
          <p className="mt-6 text-sm text-landing-muted">
            License only the modules you need today.
            <br />
            Add more later — your data is already connected.
          </p>
          <ShowInterestCta className="mt-4" />
        </FadeIn>
      </div>

      <FadeIn delayMs={350} scale className="relative mx-auto mt-16 max-w-xs sm:max-w-sm">
        <Parallax strength={24}>
          <div className="landing-glow landing-glow-pulse rounded-[10%]">
            <Image
              src="/screens/business-overview.png"
              alt={`${brandName()}'s Executive Dashboard on a phone: businesses, offerings, prospects and AI credits, and what each module needs today -- open jobs, low-stock alerts, open tickets and e-invoices`}
              width={752}
              height={1624}
              priority
              className="h-auto w-full"
            />
          </div>
        </Parallax>
      </FadeIn>
    </section>
  );
}
