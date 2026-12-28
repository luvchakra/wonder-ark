import Image from "next/image";
import { brandName } from "@cofounderai/core/lib/brand";
import { WaitlistForm } from "../waitlist/waitlist-form";
import { LandingButton } from "./landing-button";
import { StartFreeButton } from "./start-free-button";

export function Hero({ signInOpen }: { signInOpen: boolean }) {
  return (
    <section className="relative overflow-hidden px-6 py-12 sm:py-16">
      <div className="landing-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,black,transparent)]" />
      <div className="relative mx-auto grid max-w-6xl grid-cols-1 items-center gap-12 md:grid-cols-[3fr_2fr]">
        <div>
          <h1 className="text-balance text-4xl font-semibold tracking-tight text-landing-fg sm:text-5xl lg:text-6xl">
            Run your whole business in one place.
          </h1>
          <p className="mt-5 max-w-xl text-lg text-landing-muted">
            Find customers, schedule jobs, track stock, send invoices and see how the money is
            doing. {brandName()} keeps it together, so you spend less time copying things from
            one app to another.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <StartFreeButton open={signInOpen} size="lg" />
            <LandingButton href="#modules" variant="secondary" size="lg">
              See what it does
            </LandingButton>
          </div>
          {signInOpen ? null : <WaitlistForm className="mt-6 max-w-md" />}
        </div>
        <Image
          src="/screens/business-overview.png"
          alt={`${brandName()} on a phone, showing a sample business: open jobs, low stock and open tickets at a glance`}
          width={752}
          height={1624}
          sizes="280px"
          priority
          className="landing-glow mx-auto h-auto w-full max-w-[240px] rounded-[15%/7%] lg:max-w-[270px]"
        />
      </div>
    </section>
  );
}
