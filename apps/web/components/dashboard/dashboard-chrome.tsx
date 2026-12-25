"use client";

import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { OrgAddressProvider } from "@cofounderai/core/shell/org-address-context";
import { appPathname, orgUrl } from "@cofounderai/core/lib/org-address";
import { AnnouncementBanner } from "@cofounderai/core/shell/announcement-banner";
import type { CustomerAnnouncement } from "@cofounderai/core/announcements/active";
import { DashboardShell } from "@cofounderai/core/shell/dashboard-shell";
import { LAUNCH_FEATURE_KEYS } from "@cofounderai/core/lib/launch-features";
import { readPinnedBusinessIds } from "@cofounderai/core/lib/pinned-businesses";
import type {
  ShellAlert,
  ShellBusiness,
  ShellNavModule,
  ShellProduct,
  ShellUser,
} from "@cofounderai/core/shell/types";
import { CreateBusinessModal } from "@cofounderai/module-discovery/components/tenancy/create-business-modal";
import { FeedbackButton } from "@/components/feedback/feedback-button";
import { CREATE_BUSINESS_EVENT } from "./create-business-event";
import type { CreateBusinessFromWebsiteState } from "@/app/(dashboard)/dashboard/actions";
import { AiChatWidget } from "@cofounderai/module-discovery/components/chat/ai-chat-widget";
import { getActiveIdsFromPath } from "@cofounderai/module-discovery/lib/tenancy/active-path";

/**
 * Client-side wrapper around the shared DashboardShell: derives the active business from
 * the URL (same /dashboard/businesses/[id]/... shape co-founder-ai's own Sidebar/
 * BusinessSelector agreed on), owns the "create business" modal's open state, and
 * threads a real sign-out action into the topbar. The layout (a Server Component)
 * fetches every other prop below and passes it straight through.
 */
export function DashboardChrome({
  modules,
  licensedModuleKeysByBusiness,
  hiddenFeaturesByBusiness,
  businesses,
  productsByBusiness,
  creditsUsedPercent,
  accountId,
  user,
  alerts,
  createBusinessAction,
  createBusinessFromWebsiteAction,
  orgAddress,
  announcementsByBusiness,
  feedbackEnabled,
  children,
}: {
  /** Straight from module-registry -- no `licensed` field yet, since that's a
   * per-business fact this component itself resolves below via
   * licensedModuleKeysByBusiness before handing modules on to DashboardShell. */
  modules: Omit<ShellNavModule, "licensed">[];
  /** Active-or-grace module keys per business (core.licenses, C-3), from
   * listLicensedModuleKeysByBusiness() -- CLAUDE.md's 4th licensing-enforcement layer
   * ("UI built from module-registry filtered by entitlements"). A business missing from
   * this map has no licensed modules at all, same as an empty array. */
  licensedModuleKeysByBusiness: Record<string, string[]>;
  /** PLATFORM-P1-16.1: launch features hidden per business. A business missing here hides them all. */
  hiddenFeaturesByBusiness: Record<string, string[]>;
  businesses: ShellBusiness[];
  productsByBusiness?: Record<string, ShellProduct[]>;
  /** Streamed by the layout (a promise) rather than awaited before the shell can
   * paint; the rail and the bell each resolve theirs behind a Suspense boundary. */
  creditsUsedPercent?: number | Promise<number | undefined>;
  accountId: string;
  user: ShellUser;
  alerts?: ShellAlert[] | Promise<ShellAlert[]>;
  createBusinessAction: (
    accountId: string,
    prevState: CreateBusinessFromWebsiteState,
    formData: FormData,
  ) => Promise<CreateBusinessFromWebsiteState>;
  createBusinessFromWebsiteAction: (
    accountId: string,
    prevState: CreateBusinessFromWebsiteState,
    formData: FormData,
  ) => Promise<CreateBusinessFromWebsiteState>;
  /** PLATFORM-P1-10.1: the organization address this page is served on (null on the main
   * address), and the base host other organizations' addresses are built from. */
  orgAddress?: { hostSlug: string | null; base: string | null; protocol: string; port?: string };
  /** PLATFORM-P1-10.13: active platform notices per business (read under the user's RLS). */
  announcementsByBusiness?: Record<string, CustomerAnnouncement[]>;
  /** PLATFORM-P1-19.1: the platform-wide switch for the Feedback button. */
  feedbackEnabled: boolean;
  children: ReactNode;
}) {
  const [creating, setCreating] = useState(false);
  // Not useAppPathname(): this component renders the OrgAddressProvider, so it sits above
  // it and would read no address -- the active business on acme.<host>/admin/... was lost.
  const pathname = appPathname(usePathname() ?? "", orgAddress?.hostSlug);
  const router = useRouter();
  const { businessSlug: activeBusinessSlug } = getActiveIdsFromPath(pathname ?? "");
  const activeBusinessId = activeBusinessSlug ? (businesses.find((b) => b.slug === activeBusinessSlug)?.id ?? null) : null;

  // A fresh or duplicated tab (or a plain refresh) landing on the bare, business-agnostic
  // /dashboard URL -- the account-wide Executive Dashboard -- honors a pinned business
  // instead: if one exists, this bounces straight to that business's own Dashboard, same
  // as clicking it in the switcher would. `router.replace` (not `push`) so the Executive
  // Dashboard never lands in browser history as a page the founder has to back out of.
  //
  // Mount-only ([] deps), deliberately not re-running on every `pathname` change: this
  // component stays mounted across client-side navigations within the dashboard layout
  // (only `children` swaps), so a `[pathname, ...]` dependency array fired this same
  // check every time pathname became "/dashboard" again -- including a founder
  // deliberately clicking back to the Executive Dashboard from inside the app, bouncing
  // them straight back out and making that page unreachable whenever a pin was set. A
  // real fresh load (new tab, duplicate tab, refresh) is exactly what remounts this
  // component, so checking once here already covers every case the pin is meant for.
  useEffect(() => {
    if (pathname !== "/dashboard" || businesses.length === 0) return;
    const pinnedIds = readPinnedBusinessIds();
    const pinnedBusiness = businesses.find((b) => pinnedIds.includes(b.id));
    if (pinnedBusiness) router.replace(`/${pinnedBusiness.slug}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // PLATFORM-P1-10.14: "New organization" on Manage organizations opens this same modal.
  useEffect(() => {
    const open = () => setCreating(true);
    window.addEventListener(CREATE_BUSINESS_EVENT, open);
    return () => window.removeEventListener(CREATE_BUSINESS_EVENT, open);
  }, []);

  // Filtered per the *active* business, not the account as a whole -- switching
  // businesses (same URL shape the business switcher already navigates to) recomputes
  // this without a full page reload, same as activeBusinessId itself already does.
  // Falls back to the first business when none is active yet (bare /dashboard, before
  // navigating into one) -- mirrors AppSidebar's own effectiveBusinessId fallback so
  // the module list and the per-business content it renders always agree.
  const effectiveBusinessId = activeBusinessId ?? businesses[0]?.id ?? null;
  // Every module is always shown -- clicking an unlicensed one routes to the business's
  // own not-licensed page (see AppSidebar's handleSelectModule) rather than the module
  // silently not existing at all, so `licensed` is carried per module instead of
  // filtering the array down like this used to.
  const annotatedModules = useMemo(() => {
    const licensedKeys = new Set(effectiveBusinessId ? licensedModuleKeysByBusiness[effectiveBusinessId] ?? [] : []);
    return modules.map((m) => ({ ...m, licensed: licensedKeys.has(m.key) }));
  }, [modules, licensedModuleKeysByBusiness, effectiveBusinessId]);

  return (
    <OrgAddressProvider hostSlug={orgAddress?.hostSlug ?? null}>
      <DashboardShell
        modules={annotatedModules}
        hiddenFeatures={(effectiveBusinessId && hiddenFeaturesByBusiness[effectiveBusinessId]) || LAUNCH_FEATURE_KEYS}
        businesses={businesses}
        activeBusinessId={activeBusinessId}
        businessHref={(businessId) => {
          // The shell's own components (AppSidebar, AppTopbar, BusinessSwitcher) all
          // still call this with a real business id -- that contract doesn't change,
          // this is the one place that turns it into the actual, slug-based URL, so
          // none of those five files need to know slugs exist at all.
          const business = businesses.find((b) => b.id === businessId);
          if (!business) return "/dashboard";
          // PLATFORM-P1-10.1: on an organization's address, another organization opens on its
          // own address (sessions are per address). The current one keeps the path form,
          // which the proxy serves from the address root.
          if (orgAddress?.hostSlug && business.slug !== orgAddress.hostSlug) {
            const url = orgUrl(business.slug, orgAddress.base, orgAddress.protocol, orgAddress.port);
            if (url) return url;
          }
          return `/${business.slug}`;
        }}
        productsByBusiness={productsByBusiness}
        creditsUsedPercent={creditsUsedPercent}
        onCreateBusiness={() => setCreating(true)}
        user={user}
        alerts={alerts}
        feedbackSlot={feedbackEnabled ? <FeedbackButton businessId={activeBusinessId} /> : null}
        menuFeedbackSlot={feedbackEnabled ? <FeedbackButton businessId={activeBusinessId} inMenu /> : null}
        chatSlot={<AiChatWidget />}
      >
        {activeBusinessId ? <AnnouncementBanner announcements={announcementsByBusiness?.[activeBusinessId] ?? []} /> : null}
        {children}
      </DashboardShell>
      {creating ? (
        <CreateBusinessModal
          action={createBusinessAction.bind(null, accountId)}
          fromWebsiteAction={createBusinessFromWebsiteAction.bind(null, accountId)}
          onClose={() => setCreating(false)}
          addressBase={orgAddress?.base ?? null}
        />
      ) : null}
    </OrgAddressProvider>
  );
}
