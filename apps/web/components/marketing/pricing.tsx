import Link from "next/link";
import { Check } from "lucide-react";
import { brandName } from "@cofounderai/core/lib/brand";
import { FREE_USE_DETAIL, FREE_USE_TITLE, PLANS_PUBLISHED } from "@cofounderai/core/billing/free-period";
import { LandingButton } from "./landing-button";
import { FadeIn } from "./fade-in";

const tiers = () => [
  {
    name: "Free",
    tagline: `Explore ${brandName()}`,
    features: ["One business, one module of your choice", "Core features of that module", "Limited AI usage", "Community support"],
    cta: "Start Free",
    href: "/signup",
    featured: false,
  },
  {
    name: "Pro",
    tagline: "License exactly what you run",
    features: [
      "Discovery, Inventory, Service, CRM or Finance",
      "Full features of every module you license",
      "Data shared automatically across licensed modules",
      "Cancel a module anytime -- 30-day read-only grace, data always kept",
    ],
    cta: "Start Building",
    href: "/signup",
    featured: true,
  },
  {
    name: "Max",
    tagline: "All five modules, one business",
    features: [
      "Every module licensed together",
      "Team roles and permissions across modules",
      "Priority support",
      "Advanced usage limits",
    ],
    cta: "Get Started",
    href: "/signup",
    featured: false,
  },
];

export function Pricing() {
  // PLATFORM-P1-20.1: no plans or prices until they are published.
  if (!PLANS_PUBLISHED) {
    return (
      <section id="pricing" className="px-6 py-20 md:py-28">
        <FadeIn>
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-balance text-3xl font-semibold tracking-tight text-landing-fg sm:text-4xl">{FREE_USE_TITLE}</h2>
            <p className="mt-4 text-landing-muted">{FREE_USE_DETAIL}</p>
            <LandingButton href="/signup" className="mt-8">
              Start Free
            </LandingButton>
          </div>
        </FadeIn>
      </section>
    );
  }

  return (
    <section id="pricing" className="px-6 py-20 md:py-28">
      <div className="mx-auto max-w-6xl">
        <FadeIn>
          <div className="text-center">
            <h2 className="text-3xl font-semibold tracking-tight text-landing-fg sm:text-4xl">
              Pricing
            </h2>
            <p className="mt-4 text-landing-muted">
              Pay for the modules you run, not a bundle you don&apos;t need. {" "}
              <Link href="/pricing" className="font-medium text-landing-accent underline-offset-4 hover:underline">
                See plan prices and AI usage
              </Link>
              .
            </p>
          </div>
        </FadeIn>

        <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-3">
          {tiers().map((tier, i) => (
            <FadeIn key={tier.name} delayMs={i * 100}>
              <div
                className={`flex h-full flex-col rounded-2xl border p-8 ${
                  tier.featured
                    ? "border-landing-accent/40 bg-landing-accent/[0.06]"
                    : "border-landing-surface-border bg-landing-surface"
                }`}
              >
                <p className="font-medium text-landing-fg">{tier.name}</p>
                <p className="mt-1 text-sm text-landing-muted">{tier.tagline}</p>
                <ul className="mt-6 flex flex-1 flex-col gap-3">
                  {tier.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2 text-sm text-landing-muted">
                      <Check className="mt-0.5 size-4 shrink-0 text-landing-accent" aria-hidden="true" />
                      {feature}
                    </li>
                  ))}
                </ul>
                <LandingButton
                  href={tier.href}
                  variant={tier.featured ? "primary" : "secondary"}
                  className="mt-8 w-full"
                >
                  {tier.cta}
                </LandingButton>
              </div>
            </FadeIn>
          ))}
        </div>
      </div>
    </section>
  );
}
