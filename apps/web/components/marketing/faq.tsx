import { brandName } from "@cofounderai/core/lib/brand";
import { FREE_UNTIL } from "@cofounderai/core/billing/free-period";
import { FadeIn } from "./fade-in";

// PLATFORM-P1-17.1: the payment and AI-sending answers describe what the app does today.
// When online payment is switched on, update them here, in pricing.tsx, trust.tsx and /pricing.
const faqs = (): [string, string][] => [
  [
    `What exactly is ${brandName()}?`,
    `${brandName()} is one portal, one login, five independently licensed modules: Discovery (customer acquisition), Inventory (products, purchasing and stock), Service (field service and jobs), CRM (a unified inbox and pipeline) and Finance (accounting, banking and GST). Every module shares the same underlying customer, item and document data.`,
  ],
  [
    "Do I have to use all five modules?",
    "No. License only the modules your business needs today, and add more later. A module you haven't licensed simply doesn't appear -- other modules keep working normally.",
  ],
  [
    "If I license a second module later, do I have to re-enter my data?",
    "No. A newly licensed module reads the same customers, items and documents your existing modules already created -- there's nothing to import.",
  ],
  [
    "What happens to my data if I cancel a module?",
    "Nothing is deleted. You get 30 days of read-only access to that module's data, then access is paused (not erased) until you reactivate -- reactivating restores everything.",
  ],
  [
    "Does the AI send messages on its own?",
    "Not unless you turn that on. AI drafts, and each message waits for you to send it; a campaign's emails go out on its schedule once you start it. Two \"Send automatically\" settings, both off to begin with, change this: in Discovery, the first email to each prospect goes out as soon as it's written, up to your mailbox's daily limit; in CRM, AI answers simple WhatsApp questions from your business details and products.",
  ],
  [
    "Can I use my own AI provider?",
    `Yes. Connect a supported AI provider with your own API key, or use ${brandName()}'s included AI credits. Either way ${brandName()} picks the right model for each task, and repeat requests are cached so you aren't billed twice.`,
  ],
  [
    "Can I invite my team and control what each person sees?",
    "Yes. Invite people by email and give each one a role -- Owner, Admin, Sales Manager, Accountant, Inventory Manager, Viewer and more -- or build your own role from a template. Access is enforced in the database for every module, so a role that can't open Inventory can't read its data either.",
  ],
  [
    "Can I get my data out?",
    "Yes. Every list can be exported to CSV or Excel with the filters you've applied, and large exports run in the background with a download link when they're ready. Exports respect each person's permissions.",
  ],
  [
    "What does it cost?",
    `You don't need to. Everything is free to use until ${FREE_UNTIL}, with no card needed. We'll publish payment plans after that. Until then, use it, enjoy it and tell us what you think.`,
  ],
  [
    "Is my business's data isolated from other businesses?",
    `Yes. Every table in every module enforces tenant isolation at the database layer -- your data is scoped to your business and to the modules you've licensed, never a client-side filter.`,
  ],
  [
    "Can one account run more than one business?",
    "Yes. One login can belong to multiple businesses, each with its own independent set of licensed modules and data.",
  ],
];

export function Faq() {
  return (
    <section id="faq" className="px-6 py-20 md:py-28">
      <div className="mx-auto max-w-3xl">
        <FadeIn>
          <h2 className="text-center text-3xl font-semibold tracking-tight text-landing-fg sm:text-4xl">
            Frequently asked questions
          </h2>
        </FadeIn>

        <FadeIn delayMs={100}>
          <div className="mt-12 flex flex-col divide-y divide-landing-surface-border rounded-2xl border border-landing-surface-border bg-landing-surface">
            {faqs().map(([question, answer]) => (
              <details key={question} className="group px-6 py-5 [&_summary::-webkit-details-marker]:hidden">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium text-landing-fg">
                  {question}
                  <span
                    className="shrink-0 text-landing-muted transition-transform group-open:rotate-45"
                    aria-hidden="true"
                  >
                    +
                  </span>
                </summary>
                <p className="mt-3 text-sm text-landing-muted">{answer}</p>
              </details>
            ))}
          </div>
        </FadeIn>
      </div>
    </section>
  );
}
