"use client";

import { useActionState } from "react";
import Link from "@cofounderai/core/navigation/link";
import { Input } from "@cofounderai/core/ui/input";
import { Label } from "@cofounderai/core/ui/label";
import { PasswordInput } from "@cofounderai/core/ui/password-input";
import { SubmitButton } from "@cofounderai/core/ui/submit-button";
import { OAUTH_PROVIDERS, OAUTH_PROVIDER_LABELS, type OAuthProvider } from "@cofounderai/core/auth/oauth-providers";
import type { AuthActionState } from "@/app/(auth)/actions";
import { heldMemberSource } from "../member-source/storage";
import { ProviderMark } from "./auth-form";

/** PLATFORM-P1-21.3: the sign-up form on a pilot invite link. One form, because Google needs the
 * email address as well: the invitation is held for that address. */
export function PilotForm({
  action,
  providers,
}: {
  action: (prevState: AuthActionState, formData: FormData) => Promise<AuthActionState>;
  providers: Record<OAuthProvider, boolean>;
}) {
  const [state, formAction] = useActionState<AuthActionState, FormData>(action, null);
  const enabled = OAUTH_PROVIDERS.filter((provider) => providers[provider]);
  return (
    <form
      action={formAction}
      // ARK-84, as on the ordinary sign-up form.
      onSubmit={(event) => {
        const field = event.currentTarget.elements.namedItem("memberSource");
        if (field instanceof HTMLInputElement) field.value = heldMemberSource() ?? "";
      }}
      className="flex flex-col gap-4"
    >
      <input type="hidden" name="memberSource" />
      <div className="flex flex-col gap-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" defaultValue={state?.email} required />
      </div>
      {state?.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
      <div className="flex flex-col gap-2">
        <Label htmlFor="name">Name</Label>
        <Input id="name" name="name" type="text" autoComplete="name" />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="password">Password</Label>
        <PasswordInput id="password" name="password" autoComplete="new-password" minLength={8} required />
      </div>
      <SubmitButton pendingText="Please wait…">Create Account</SubmitButton>
      {enabled.length > 0 ? (
        <>
          <p className="text-center text-xs text-muted-foreground">Or enter your email above and skip the password</p>
          {enabled.map((provider) => (
            <SubmitButton key={provider} name="provider" value={provider} formNoValidate variant="outline" className="w-full" pendingText="Please wait…">
              <ProviderMark provider={provider} />
              Continue with {OAUTH_PROVIDER_LABELS[provider]}
            </SubmitButton>
          ))}
        </>
      ) : null}
      <p className="text-center text-sm text-muted-foreground">
        Already joined?{" "}
        <Link href="/login?access=1" className="underline underline-offset-4">
          Log in →
        </Link>
      </p>
    </form>
  );
}
