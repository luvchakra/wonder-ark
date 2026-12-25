"use client";

import { useActionState } from "react";
import { SubmitButton } from "@cofounderai/core/ui/submit-button";
import { resendConfirmation, type ResendState } from "@/app/(auth)/actions";

/** ARK-43: shown under the sign-in form when the password was right but the email was never
 * confirmed. */
export function ResendConfirmation({ email }: { email: string }) {
  const [state, action] = useActionState<ResendState, FormData>(resendConfirmation, null);
  if (state?.sent) {
    return (
      <p role="status" className="text-sm">
        {state.message}
      </p>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="email" value={email} />
      <SubmitButton variant="outline" className="w-full" pendingText="Sending…">
        Send a new link
      </SubmitButton>
      {state ? (
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
