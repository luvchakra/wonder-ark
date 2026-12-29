import Link from "@cofounderai/core/navigation/link";
import { WonderArkLogo } from "@cofounderai/core/shell/wonderark-logo";
import { FREE_USE_LINE, PLANS_PUBLISHED } from "@cofounderai/core/billing/free-period";
import { brand, brandName } from "@cofounderai/core/lib/brand";
import { contactEmail } from "../../lib/legal";

/** Real, working destinations only. Section links are absolute (`/#...`) so they also work from
 * /help, /pricing and the legal pages, which share this footer. The help guides are signed-in
 * only, so the public footer doesn't link them. */
const COLUMNS = (signInOpen: boolean): { title: string; links: [string, string][] }[] => [
  {
    title: "Product",
    links: [
      ["What it does", "/#modules"],
      ["How it works", "/#how-it-works"],
      ["Questions", "/#faq"],
      ["Pricing", "/pricing"],
    ],
  },
  {
    title: "Company",
    links: [
      // PLATFORM-P1-13.1: open positions, from WonderWorks.
      ["Careers", "/careers"],
      ["Email us", `mailto:${contactEmail()}`],
      // PLATFORM-P1-21.1: the header's Log In is greyed out then, so admins and pilot users get in from here.
      ...(signInOpen ? [] : [["Already have access?", "/login?access=1"] as [string, string]]),
    ],
  },
  {
    title: "Legal",
    links: [
      ["Terms of Service", "/terms"],
      ["Privacy Policy", "/privacy"],
    ],
  },
];

const LINK = "text-sm text-landing-muted hover:text-landing-fg";

export function Footer({ signInOpen }: { signInOpen: boolean }) {
  return (
    <footer className="border-t border-landing-surface-border px-6 py-10">
      <div className="mx-auto max-w-6xl">
        <div className="grid grid-cols-2 gap-8 sm:grid-cols-4">
          <Link href="/" aria-label={brandName()} className="col-span-2 inline-block sm:col-span-1">
            <WonderArkLogo variant="horizontal" size="md" alt={brandName()} />
          </Link>
          {COLUMNS(signInOpen).map((column) => (
            <div key={column.title}>
              <p className="text-sm font-medium text-landing-fg">{column.title}</p>
              <ul className="mt-3 flex flex-col gap-2">
                {column.links.map(([label, href]) => (
                  <li key={label}>
                    {/* A real route navigates client-side; section anchors and mailto are plain links. */}
                    {/#|^mailto:/.test(href) ? (
                      <a href={href} className={LINK}>
                        {label}
                      </a>
                    ) : (
                      <Link href={href} className={LINK}>
                        {label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-8 flex flex-col gap-2 border-t border-landing-surface-border pt-6 text-xs text-landing-muted">
          <p>{brand().footerText ?? `© ${new Date().getFullYear()} ${brandName()}. All rights reserved.`}</p>
          {/* PLATFORM-P1-20.1 */}
          {PLANS_PUBLISHED ? null : <p>{FREE_USE_LINE}</p>}
        </div>
      </div>
    </footer>
  );
}
