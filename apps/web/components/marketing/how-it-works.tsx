import Image from "next/image";
import { brandName } from "@cofounderai/core/lib/brand";

/** One job followed through Service, Inventory and Finance (docs/user-guides/03-service-fsm.md). */
const STEPS: [string, string][] = [
  ["Your customer says yes", "They approve the estimate online, and the job is created for you."],
  ["You plan the visit", "Pick who goes and when. The parts they need are set aside from your stock."],
  ["The work gets done", "Mark the job complete, and the parts used come off your stock count."],
  ["You send the invoice", "It starts from the estimate they approved, and the sale goes into your accounts."],
];

export function HowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-16 px-6 py-12 sm:py-16">
      <div className="mx-auto max-w-6xl">
        <h2 className="text-3xl font-semibold tracking-tight text-landing-fg sm:text-4xl">Enter it once, use it everywhere</h2>
        <p className="mt-3 max-w-2xl text-landing-muted">
          Here is one job from start to finish, using Service, Inventory and Finance together.
        </p>
        <div className="mt-10 grid grid-cols-1 items-center gap-10 lg:grid-cols-[2fr_3fr]">
          <ol className="flex flex-col gap-6">
            {STEPS.map(([title, body], i) => (
              <li key={title} className="flex gap-4">
                <span
                  aria-hidden="true"
                  className="flex size-7 shrink-0 items-center justify-center rounded-full bg-landing-accent text-sm font-medium text-landing-accent-foreground"
                >
                  {i + 1}
                </span>
                <div>
                  <h3 className="font-semibold text-landing-fg">{title}</h3>
                  <p className="mt-1 text-sm text-landing-muted">{body}</p>
                </div>
              </li>
            ))}
          </ol>
          <Image
            src="/screens/fsm-schedule.png"
            alt={`The week's schedule in ${brandName()} for a sample business, with each person's visits`}
            width={2800}
            height={1800}
            sizes="(min-width: 1024px) 660px, 100vw"
            className="h-auto w-full rounded-xl border border-landing-surface-border shadow-lg"
          />
        </div>
      </div>
    </section>
  );
}
