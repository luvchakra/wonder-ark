"use client";

import { useState } from "react";
import Link from "@cofounderai/core/navigation/link";
import { WonderArkLogo } from "@cofounderai/core/shell/wonderark-logo";
import { Menu, X } from "lucide-react";
import { brandName } from "@cofounderai/core/lib/brand";
import { cn } from "@cofounderai/core/lib/utils";
import { StartFreeButton } from "./start-free-button";

/**
 * Section links point at the landing page's own anchors (`/#modules`, not `#modules`), so
 * they still work from /help, /pricing and the legal pages, which share this bar; they are
 * plain anchors -- a hash jump on the landing page itself. `/pricing` is a real route,
 * rendered with `next/link` below so it navigates client-side instead of reloading the
 * app; so is `/careers`. The help guides are signed-in only (reached from the account menu), so this public
 * bar doesn't link them.
 */
const NAV_LINKS = [
  { href: "/#modules", label: "What it does" },
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#faq", label: "Questions" },
  { href: "/pricing", label: "Pricing" },
  // PLATFORM-P1-13.1: open positions, from WonderWorks.
  { href: "/careers", label: "Careers" },
];

const isRoute = (href: string) => !href.includes("#");

/** PLATFORM-P1-21.1: greyed out while sign-in shows "Coming soon". */
function LogIn({ open, className, onClick }: { open: boolean; className: string; onClick?: () => void }) {
  return open ? (
    <Link href="/login" onClick={onClick} className={className}>
      Log In
    </Link>
  ) : (
    <button type="button" disabled className={cn(className, "pointer-events-none opacity-50")}>
      Log In
    </button>
  );
}

export function Navbar({ signInOpen }: { signInOpen: boolean }) {
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 border-b border-landing-surface-border bg-landing-bg/80 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
        <Link href="/" aria-label={brandName()} className="shrink-0">
          <WonderArkLogo variant="horizontal" size="md" alt={brandName()} priority />
        </Link>

        <nav className="hidden items-center gap-6 md:flex lg:gap-8" aria-label="Primary">
          {NAV_LINKS.map((link) =>
            isRoute(link.href) ? (
              <Link
                key={link.href}
                href={link.href}
                className="text-sm text-landing-muted transition-colors hover:text-landing-fg"
              >
                {link.label}
              </Link>
            ) : (
              <a
                key={link.href}
                href={link.href}
                className="text-sm text-landing-muted transition-colors hover:text-landing-fg"
              >
                {link.label}
              </a>
            ),
          )}
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          <LogIn open={signInOpen} className="text-sm font-medium text-landing-muted transition-colors hover:text-landing-fg" />
          <StartFreeButton open={signInOpen} />
        </div>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={open ? "Close menu" : "Open menu"}
          className="text-landing-fg md:hidden"
        >
          {open ? <X className="size-6" aria-hidden="true" /> : <Menu className="size-6" aria-hidden="true" />}
        </button>
      </div>

      {open ? (
        <nav
          aria-label="Mobile"
          className="flex flex-col gap-1 border-t border-landing-surface-border px-6 py-4 md:hidden"
        >
          {NAV_LINKS.map((link) => {
            const className =
              "rounded-md px-2 py-2.5 text-sm text-landing-muted hover:bg-landing-bg hover:text-landing-fg";
            return isRoute(link.href) ? (
              <Link key={link.href} href={link.href} onClick={() => setOpen(false)} className={className}>
                {link.label}
              </Link>
            ) : (
              <a key={link.href} href={link.href} onClick={() => setOpen(false)} className={className}>
                {link.label}
              </a>
            );
          })}
          <div className="mt-2 flex flex-col gap-2 border-t border-landing-surface-border pt-4">
            <LogIn
              open={signInOpen}
              onClick={() => setOpen(false)}
              className="rounded-md px-2 py-2.5 text-center text-sm font-medium text-landing-fg hover:bg-landing-bg"
            />
            <StartFreeButton open={signInOpen} className="w-full" />
          </div>
        </nav>
      ) : null}
    </header>
  );
}
