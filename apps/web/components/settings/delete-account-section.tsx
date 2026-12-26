"use client";

import { useActionState } from "react";
import type { DeletionPlan } from "@cofounderai/core/auth/delete-account";
import { Fold } from "@cofounderai/core/ui/fold";
import { Input } from "@cofounderai/core/ui/input";
import { Label } from "@cofounderai/core/ui/label";
import { PasswordInput } from "@cofounderai/core/ui/password-input";
import { SubmitButton } from "@cofounderai/core/ui/submit-button";
import type { PasswordActionState } from "@/app/(dashboard)/dashboard/settings/profile/actions";

const OUTCOME: Record<DeletionPlan[number]["outcome"], string> = {
  leave: "carries on without you",
  close: "is switched off, and its records are kept",
  blocked: "needs another owner first",
};

/** ARK-43: folded away, says what happens to each business, and asks for the password. */
export function DeleteAccountSection({
  email,
  hasPasswordSignIn,
  plan,
  deleteAccountAction,
}: {
  email: string;
  hasPasswordSignIn: boolean;
  /** Null when it couldn't be read: then nothing is offered. */
  plan: DeletionPlan | null;
  deleteAccountAction: (prevState: PasswordActionState, formData: FormData) => Promise<PasswordActionState>;
}) {
  const [state, action] = useActionState<PasswordActionState, FormData>(deleteAccountAction, null);
  if (!plan) {
    return (
      <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-6">
        <h2 className="text-base font-semibold">Delete account</h2>
        <p className="text-sm text-muted-foreground">Unavailable right now. Try again in a few minutes.</p>
      </section>
    );
  }
  const blocked = plan.some((business) => business.outcome === "blocked");

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-6">
      <h2 className="text-base font-semibold">Delete account</h2>
      <Fold label="Delete account" contentClassName="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          This deletes your sign-in, profile and access for good. It can&apos;t be undone.
        </p>
        {plan.length > 0 ? (
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
            {plan.map((business, index) => (
              <li key={index}>
                <span className="font-medium">{business.name}</span> {OUTCOME[business.outcome]}
              </li>
            ))}
          </ul>
        ) : null}
        {blocked ? (
          <p className="text-sm">
            Other people work in a business only you own. Use Transfer ownership on its Users page first, then come back.
          </p>
        ) : (
          <form action={action} className="flex flex-col gap-4">
            {hasPasswordSignIn ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="deletePassword">Your password</Label>
                <PasswordInput id="deletePassword" name="deletePassword" autoComplete="current-password" required />
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="deleteEmail">Type {email} to confirm</Label>
                <Input id="deleteEmail" name="deleteEmail" autoComplete="off" required />
              </div>
            )}
            {state && "error" in state ? (
              <p role="alert" className="text-sm text-destructive">
                {state.error}
              </p>
            ) : null}
            <SubmitButton variant="destructive" size="sm" className="w-fit" pendingText="Deleting…">
              Delete my account
            </SubmitButton>
          </form>
        )}
      </Fold>
    </section>
  );
}
