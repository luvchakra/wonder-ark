import Image from "next/image";
import { Check } from "lucide-react";
import { FadeIn } from "./fade-in";

const MODULES: {
  name: string;
  tagline: string;
  body: string;
  features: string[];
  image: string;
  imageAlt: string;
  frame: "desktop" | "mobile";
}[] = [
  {
    name: "Discovery",
    tagline: "Find customers and start the conversation",
    body: "Per business offering, AI builds your ideal customer profile, finds and scores real accounts, and explains why each is worth a conversation now. From a website address it writes the first emails, or a sign-up page and the posts to share it.",
    features: [
      "Ideal customer profiles and scored prospects, per offering",
      "Email campaigns with follow-ups, sent from your own mailbox",
      "A sign-up page and posts to share, if you sell to consumers",
      "One-click handoff into CRM and Service",
    ],
    image: "/screens/discovery-pipeline.png",
    imageAlt: "An offering's Prospects tab: scored accounts grouped by stage, with fit score, status and the next action",
    frame: "desktop",
  },
  {
    name: "Inventory",
    tagline: "One stock count, everywhere it's promised",
    body: "Products, warehouses, purchase orders, sales orders and returns share the same catalog and the same stock levels every other module reads from.",
    features: [
      "Multi-warehouse stock with low-stock alerts",
      "Purchase orders and supplier management",
      "Sales orders, invoices and returns",
      "The same item record a job or invoice reserves against",
    ],
    image: "/screens/inventory-dashboard.png",
    imageAlt: "Inventory dashboard on a phone: inventory value, stock counts, the daily brief and the reorder watchlist",
    frame: "mobile",
  },
  {
    name: "Service",
    tagline: "Jobs, crew and parts, on one calendar",
    body: "Turn a won opportunity into a scheduled job, dispatch a crew, and consume the right parts from the same inventory the job is billed against.",
    features: [
      "Opportunity-to-job pipeline",
      "Crew scheduling and dispatch calendar",
      "Mobile-friendly field work: time, notes, signatures",
      "Job invoicing tied straight to inventory",
    ],
    image: "/screens/fsm-schedule.png",
    imageAlt: "Service schedule for the week, by technician, with work, estimate and reminder events",
    frame: "desktop",
  },
  {
    name: "CRM",
    tagline: "One inbox, whichever channel they used",
    body: "Conversations from WhatsApp, email and your other channels become tickets in one shared inbox, tied to the same customer record that Inventory and Service already know about.",
    features: [
      "Unified inbox across channels",
      "WhatsApp replies drafted from your own business details",
      "Lead lifecycle and opportunity pipeline",
      "Follow-up queue so nothing goes quiet",
    ],
    image: "/screens/crm-inbox.png",
    imageAlt: "CRM inbox on a phone: customer tickets by channel, with status, assignee and Customer 360",
    frame: "mobile",
  },
  {
    name: "Finance",
    tagline: "Accounting and GST from the sales you already recorded",
    body: "Invoices, bills, payments and expenses post themselves to a double-entry ledger, and statements, bank reconciliation and GST returns are built from the same records Inventory and Service already created.",
    features: [
      "Invoices, bills and payments post to the ledger automatically",
      "P&L, balance sheet and cash flow, drill down to every entry",
      "Bank reconciliation with saved categorisation rules",
      "GSTINs, and GST return figures ready to file",
    ],
    image: "/screens/finance-dashboard.png",
    imageAlt: "Finance dashboard: cash, receivables, payables, profit and GST position, with compliance risks and upcoming filings",
    frame: "desktop",
  },
];

const FRAME_DIMENSIONS = {
  desktop: { width: 1620, height: 1041, wrapperClass: "w-full max-w-xl rounded-xl border border-landing-surface-border shadow-lg" },
  mobile: { width: 752, height: 1624, wrapperClass: "mx-auto w-full max-w-[240px] rounded-[10%] drop-shadow-xl" },
} as const;

export function Modules() {
  return (
    <section id="modules" className="px-6 py-20 md:py-28">
      <div className="mx-auto max-w-6xl">
        <FadeIn>
          <div className="max-w-2xl">
            <p className="text-xs font-semibold tracking-widest text-landing-accent uppercase">
              Five modules, one platform
            </p>
            <h2 className="mt-3 text-balance text-3xl font-semibold tracking-tight text-landing-fg sm:text-4xl">
              License what you need today. Everything else is already connected.
            </h2>
            <p className="mt-4 text-landing-muted">
              Every module reads and writes the same customers, items, jobs and
              documents -- so turning one on doesn&apos;t mean re-entering data the
              others already have.
            </p>
          </div>
        </FadeIn>

        <div className="mt-16 flex flex-col gap-24">
          {MODULES.map((mod, i) => (
            <FadeIn key={mod.name} delayMs={i * 50}>
              <div
                id={`module-${mod.name.toLowerCase()}`}
                className={`grid scroll-mt-24 grid-cols-1 items-center gap-10 lg:grid-cols-2 ${
                  i % 2 === 1 ? "lg:[&>*:first-child]:order-2" : ""
                }`}
              >
                <div>
                  <p className="text-sm font-semibold text-landing-accent">{mod.name}</p>
                  <h3 className="mt-1 text-2xl font-semibold text-landing-fg">{mod.tagline}</h3>
                  <p className="mt-3 text-landing-muted">{mod.body}</p>
                  <ul className="mt-5 flex flex-col gap-2.5">
                    {mod.features.map((f) => (
                      <li key={f} className="flex items-start gap-2 text-sm text-landing-fg">
                        <Check className="mt-0.5 size-4 shrink-0 text-landing-accent" aria-hidden="true" />
                        {f}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className={FRAME_DIMENSIONS[mod.frame].wrapperClass}>
                  <Image
                    src={mod.image}
                    alt={mod.imageAlt}
                    width={FRAME_DIMENSIONS[mod.frame].width}
                    height={FRAME_DIMENSIONS[mod.frame].height}
                    className="h-auto w-full"
                  />
                </div>
              </div>
            </FadeIn>
          ))}
        </div>
      </div>
    </section>
  );
}
