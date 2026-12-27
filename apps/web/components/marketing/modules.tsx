import { Boxes, CalendarClock, Landmark, MessageCircleQuestion, Target, Users, type LucideIcon } from "lucide-react";
import { brandName } from "@cofounderai/core/lib/brand";

/** What each part does for the person using it. Only what works for a new business today: a
 * feature hidden by packages/core/src/lib/launch-features.ts doesn't belong here. */
const MODULES: { name: string; benefit: string; body: string; icon: LucideIcon }[] = [
  {
    name: "Discovery",
    benefit: "Find new customers",
    body: "Enter your website address. It suggests who is likely to buy, looks for companies that fit and drafts a first email for you to check and send.",
    icon: Target,
  },
  {
    name: "CRM",
    benefit: "Follow up on time",
    body: "Keep your leads, deals and follow-ups together. Open a customer to see their history before you call.",
    icon: Users,
  },
  {
    name: "Service",
    benefit: "Get jobs done and billed",
    body: "Customers approve estimates online. You plan the visits, your team sees their day on their phone, and you invoice from the job.",
    icon: CalendarClock,
  },
  {
    name: "Inventory",
    benefit: "Know what's in stock",
    body: "See what you have, what's already promised and what's running low, so you can reorder in time and don't sell what you haven't got.",
    icon: Boxes,
  },
  {
    name: "Finance",
    benefit: "See where your money stands",
    body: "Check who owes you, what you owe and whether you're making a profit. Your GST figures are ready to download when it's time to file.",
    icon: Landmark,
  },
];

const CARD = "h-full scroll-mt-24 rounded-xl border border-landing-surface-border bg-landing-surface p-6";

export function Modules() {
  return (
    <section id="modules" className="scroll-mt-16 px-6 py-12 sm:py-16">
      <div className="mx-auto max-w-6xl">
        <h2 className="text-3xl font-semibold tracking-tight text-landing-fg sm:text-4xl">What it helps you do</h2>
        <p className="mt-3 text-landing-muted">Use one part or all five. You can add another whenever you need it.</p>
        <ul className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {MODULES.map(({ name, benefit, body, icon: Icon }) => (
            <li key={name} id={`module-${name.toLowerCase()}`} className={CARD}>
              <p className="flex items-center gap-2 text-sm font-medium text-landing-accent">
                <Icon className="size-4" aria-hidden="true" />
                {name}
              </p>
              <h3 className="mt-3 text-lg font-semibold text-landing-fg">{benefit}</h3>
              <p className="mt-2 text-sm text-landing-muted">{body}</p>
            </li>
          ))}
          <li className={CARD}>
            <p className="flex items-center gap-2 text-sm font-medium text-landing-accent">
              <MessageCircleQuestion className="size-4" aria-hidden="true" />
              AI Assistant
            </p>
            <h3 className="mt-3 text-lg font-semibold text-landing-fg">Just ask</h3>
            <p className="mt-2 text-sm text-landing-muted">
              Ask {brandName()} a question about your business in plain words. It answers from your own records and never
              changes them.
            </p>
          </li>
        </ul>
      </div>
    </section>
  );
}
