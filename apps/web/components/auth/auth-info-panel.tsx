import { Boxes, CalendarClock, Landmark, Target, Users } from "lucide-react";
import { brandName } from "@cofounderai/core/lib/brand";

/** Same promises as the home page (components/marketing/modules.tsx), in fewer words. */
const HIGHLIGHTS = [
  { icon: Target, label: "Find new customers", detail: "See who is likely to buy, with a first email drafted for you" },
  { icon: Users, label: "Follow up on time", detail: "Leads, deals and follow-ups together" },
  { icon: CalendarClock, label: "Get jobs done and billed", detail: "Estimates, visits and invoices" },
  { icon: Boxes, label: "Know what's in stock", detail: "What you have, and what's running low" },
  { icon: Landmark, label: "See where your money stands", detail: "What you're owed, what you owe and your profit" },
];

/** The context a visitor lands on `/login` or `/signup` without. Shown alongside the auth form
 * on wide screens (`hidden lg:flex`); the form itself stays the whole page on narrow ones
 * rather than pushing it below a long panel. */
export function AuthInfoPanel() {
  return (
    <div className="hidden max-w-md flex-col gap-8 lg:flex">
      <h2 className="text-3xl font-semibold tracking-tight text-landing-fg">
        Run your whole business in one place with {brandName()}.
      </h2>
      <ul className="flex flex-col gap-4">
        {HIGHLIGHTS.map((item) => (
          <li key={item.label} className="flex items-start gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full border border-landing-surface-border bg-landing-bg-elevated">
              <item.icon className="size-4 text-landing-accent" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold text-landing-fg">{item.label}</p>
              <p className="text-sm text-landing-muted">{item.detail}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
