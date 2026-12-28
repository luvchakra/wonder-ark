import { brandName } from "@cofounderai/core/lib/brand";
import { FREE_UNTIL } from "@cofounderai/core/billing/free-period";
import { StartFreeButton } from "./start-free-button";

// PLATFORM-P1-17.1: the payment and AI-sending answers describe what the app does today.
// When online payment is switched on, update them here and on /pricing.
const faqs = (): [string, string][] => [
  [
    "What does it cost?",
    `Nothing until ${FREE_UNTIL}, and you don't need a card. We'll publish payment plans after that.`,
  ],
  [
    "Does AI send messages without asking me?",
    "Not unless you turn that on. AI writes drafts, and you decide what goes out. If you'd rather it sent first emails or simple WhatsApp replies for you, there are \"Send automatically\" settings, both off to begin with.",
  ],
  [
    "Can I answer WhatsApp messages in it?",
    `You can connect your own WhatsApp Business account in CRM and reply from there. This is new and takes some setting up with Meta first, so don't count on it from day one.`,
  ],
  [
    "Does it file my GST return?",
    "No. It prepares your sales and purchase figures for the month, and you or your accountant file the return.",
  ],
  [
    "Can my team use it too?",
    "Yes. Invite people by email and choose a role for each one, so they only see what they need.",
  ],
  [
    "Is my data private, and can I take it with me?",
    "Yes. Other businesses can't see your data. You can export your lists to Excel or CSV, and if you stop using a part, its data is kept in case you come back.",
  ],
];

export function Faq({ signInOpen }: { signInOpen: boolean }) {
  return (
    <section id="faq" className="scroll-mt-16 px-6 py-12 sm:py-16">
      <div className="mx-auto max-w-3xl">
        <h2 className="text-center text-3xl font-semibold tracking-tight text-landing-fg sm:text-4xl">Common questions</h2>
        <div className="mt-8 flex flex-col divide-y divide-landing-surface-border rounded-2xl border border-landing-surface-border bg-landing-surface">
          {faqs().map(([question, answer]) => (
            <details key={question} className="group px-6 py-4 [&_summary::-webkit-details-marker]:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium text-landing-fg">
                {question}
                <span className="shrink-0 text-landing-muted transition-transform group-open:rotate-45" aria-hidden="true">
                  +
                </span>
              </summary>
              <p className="mt-3 text-sm text-landing-muted">{answer}</p>
            </details>
          ))}
        </div>
        <div className="mt-12 text-center">
          <p className="text-lg text-landing-fg">Start with the part of {brandName()} you need most.</p>
          <StartFreeButton open={signInOpen} size="lg" className="mt-5" />
        </div>
      </div>
    </section>
  );
}
