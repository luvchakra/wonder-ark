"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { decideMemberSource, isArrivalPage } from "@cofounderai/core/privacy/member-source";
import { heldMemberSource, holdMemberSource, markMemberSourceSent } from "./storage";

/**
 * ARK-84: notes in this tab where a visitor came from, and hands it over once they have joined.
 * In the root layout, so it sees the first page whichever it is. Draws nothing, and every failure
 * is silent: joining never waits for it.
 */
export function MemberSource({ mainHost }: { mainHost: string }) {
  const pathname = usePathname();

  useEffect(() => {
    // The email sign-up form carried it (auth-form.tsx).
    if (pathname === "/signup/check-email") return markMemberSourceSent();

    const here = window.location.hostname;
    const onOrgAddress = here.endsWith(`.${mainHost}`) && here !== `www.${mainHost}`;
    if (onOrgAddress) return;

    if (isArrivalPage(pathname)) {
      holdMemberSource(decideMemberSource({ url: window.location.href, referrer: document.referrer, ownHosts: [here, mainHost] }));
      // An invitation page is also where someone lands after joining to accept it.
      if (!pathname.startsWith("/invite/")) return;
    }

    const held = heldMemberSource();
    if (!held) return;
    fetch("/api/member-source", { method: "POST", headers: { "Content-Type": "application/json" }, body: held, keepalive: true })
      .then((response) => {
        if (response.ok) markMemberSourceSent();
      })
      .catch(() => {});
  }, [pathname, mainHost]);

  return null;
}
