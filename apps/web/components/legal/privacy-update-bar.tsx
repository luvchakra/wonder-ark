"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import Link from "@cofounderai/core/navigation/link";
import { Button } from "@cofounderai/core/ui/button";
import { acceptLegalVersionsAction } from "@/app/legal/accept/actions";

const STORAGE_KEY = "wonderark-privacy-update-declined";
const noSubscription = () => () => {};

function readDeclined(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null; // storage blocked: the bar simply shows again on the next visit
  }
}

/**
 * PLATFORM-P1-09.4: an updated Privacy Policy, asked about in a bar the user can ignore (owner,
 * 2026-12-29). Only "Yes, I agree" records an acceptance. "No, thank you" records nothing on
 * the server: this browser stops asking this user until the next version.
 */
export function PrivacyUpdateBar({ userId, versionId }: { userId: string; versionId: string }) {
  const declineKey = `${userId}:${versionId}`;
  // The server can't see the choice, so it renders nothing and the browser decides.
  const declined = useSyncExternalStore(noSubscription, readDeclined, () => declineKey) === declineKey;
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (declined || closed) return null;

  function decline() {
    try {
      window.localStorage.setItem(STORAGE_KEY, declineKey);
    } catch {
      // Storage blocked: closed for now, asked again on the next visit.
    }
    setClosed(true);
  }

  function agree() {
    start(async () => {
      setError(null);
      try {
        const result = await acceptLegalVersionsAction([versionId]);
        if (result.ok) setClosed(true);
        else setError(result.error);
      } catch {
        setError("Your answer wasn't saved. Try again.");
      }
    });
  }

  return (
    // Above the round menu button on a phone; beside the sidebar on a wide screen.
    <section
      aria-label="Privacy update"
      className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-30 flex flex-col gap-3 rounded-xl border bg-card p-3 text-sm text-card-foreground shadow-lg sm:flex-row sm:items-center sm:justify-between lg:right-4 lg:bottom-4 lg:left-72"
    >
      <div>
        <p>
          Please agree to our updated{" "}
          <Link href="/privacy" target="_blank" className="text-primary underline underline-offset-2">
            privacy page
          </Link>
          .
        </p>
        {error ? (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 gap-2">
        <Button size="sm" onClick={agree} disabled={pending}>
          {pending ? "Saving…" : "Yes, I agree"}
        </Button>
        <Button size="sm" variant="ghost" onClick={decline} disabled={pending}>
          No, thank you
        </Button>
      </div>
    </section>
  );
}
