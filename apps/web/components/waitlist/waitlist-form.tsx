"use client";

import { useActionState } from "react";
import Link from "@cofounderai/core/navigation/link";
import { cn } from "@cofounderai/core/lib/utils";
import { Input } from "@cofounderai/core/ui/input";
import { SubmitButton } from "@cofounderai/core/ui/submit-button";
import { joinWaitlist } from "./actions";

/** PLATFORM-P1-21.2: shown beside "Coming soon". */
export function WaitlistForm({ className }: { className?: string }) {
  const [state, action] = useActionState(joinWaitlist, null);
  if (state?.joined) {
    return (
      <p role="status" className={cn("text-sm font-medium text-landing-fg", className)}>
        Thanks, you&apos;re on the waitlist.
      </p>
    );
  }
  return (
    <form action={action} className={cn("flex flex-col gap-2", className)}>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input name="email" type="email" autoComplete="email" aria-label="Email for the waitlist" placeholder="Your email" defaultValue={state?.email} maxLength={254} required />
        <SubmitButton pendingText="Joining…">Join the waitlist</SubmitButton>
      </div>
      {state?.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
      <p className="text-xs text-landing-muted">
        We&apos;ll only use it to tell you when sign-up opens.{" "}
        <Link href="/privacy" className="underline hover:text-landing-fg">
          Privacy
        </Link>
      </p>
    </form>
  );
}
