"use client";

import { useActionState } from "react";
import { Fold } from "@cofounderai/core/ui/fold";
import { Label } from "@cofounderai/core/ui/label";
import { PasswordInput } from "@cofounderai/core/ui/password-input";
import { SubmitButton } from "@cofounderai/core/ui/submit-button";
import type { PasswordActionState } from "@/app/(dashboard)/dashboard/settings/profile/actions";

function Result({ state }: { state: PasswordActionState }) {
  if (!state) return null;
  return "error" in state ? (
    <p role="alert" className="text-sm text-destructive">
      {state.error}
    </p>
  ) : (
    <p role="status" className="text-sm text-muted-foreground">
      {state.success}
    </p>
  );
}

/**
 * ARK-45: change the password while signed in. Someone who only ever used Google, Microsoft
 * or LinkedIn has no current password to type, so they get the emailed link alone.
 */
export function PasswordSection({
  hasPasswordSignIn,
  changePasswordAction,
  emailPasswordLinkAction,
}: {
  hasPasswordSignIn: boolean;
  changePasswordAction: (prevState: PasswordActionState, formData: FormData) => Promise<PasswordActionState>;
  emailPasswordLinkAction: () => Promise<PasswordActionState>;
}) {
  const [changeState, changeAction] = useActionState<PasswordActionState, FormData>(changePasswordAction, null);
  const [linkState, linkAction] = useActionState<PasswordActionState>(emailPasswordLinkAction, null);

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-6">
      <h2 className="text-base font-semibold">Password</h2>
      {hasPasswordSignIn ? (
        <Fold label="Change password" contentClassName="flex flex-col gap-4">
          <form action={changeAction} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="currentPassword">Current password</Label>
              <PasswordInput id="currentPassword" name="currentPassword" autoComplete="current-password" required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="password">New password</Label>
              <PasswordInput id="password" name="password" autoComplete="new-password" minLength={8} required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="confirmPassword">Confirm new password</Label>
              <PasswordInput id="confirmPassword" name="confirmPassword" autoComplete="new-password" minLength={8} required />
            </div>
            <Result state={changeState} />
            <SubmitButton size="sm" className="w-fit" pendingText="Saving…">
              Save new password
            </SubmitButton>
          </form>
          <form action={linkAction} className="flex flex-col gap-2">
            <SubmitButton variant="link" size="sm" className="h-auto w-fit p-0" pendingText="Sending…">
              Forgot it? Email me a link
            </SubmitButton>
            <Result state={linkState} />
          </form>
        </Fold>
      ) : (
        <form action={linkAction} className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">You sign in without a password. We can email you a link to set one.</p>
          <SubmitButton variant="outline" size="sm" className="w-fit" pendingText="Sending…">
            Email me a link
          </SubmitButton>
          <Result state={linkState} />
        </form>
      )}
    </section>
  );
}
