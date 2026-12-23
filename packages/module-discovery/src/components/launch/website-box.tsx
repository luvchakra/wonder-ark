"use client";

import { useActionState } from "react";
import type { AiActionState } from "@cofounderai/core/actions/ai-action-state";
import { Input } from "@cofounderai/core/ui/input";
import { SubmitButton } from "@cofounderai/core/ui/submit-button";

/** DISC-LAUNCH-P0-01.1: the one field the flow starts from. */
export function WebsiteBox({ action, defaultWebsite }: { action: (state: AiActionState, formData: FormData) => Promise<AiActionState>; defaultWebsite: string }) {
  const [state, formAction] = useActionState<AiActionState, FormData>(action, null);
  return (
    <section aria-labelledby="website-box" className="flex flex-col gap-3 rounded-xl border bg-card p-5">
      <div className="flex flex-col gap-1">
        <h1 id="website-box" className="text-xl font-semibold">
          Get customers from a website address
        </h1>
        <p className="text-sm text-muted-foreground">We read the site, work out who buys, find where to reach them, and write the messages. Nothing is sent until you press Start.</p>
      </div>
      <form action={formAction} className="flex flex-col gap-2 sm:flex-row">
        <Input name="website" aria-label="Website address" placeholder="yourcompany.com" defaultValue={defaultWebsite} inputMode="url" autoComplete="url" autoCapitalize="none" required className="sm:flex-1" />
        <SubmitButton pendingText="Opening...">Find customers</SubmitButton>
      </form>
      {state?.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
    </section>
  );
}
