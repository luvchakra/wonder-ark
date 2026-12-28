"use client";

import { useActionState, useState, useTransition, type ComponentProps, type FormEvent } from "react";
import { ExternalLink } from "lucide-react";
import type { AiActionState } from "@cofounderai/core/actions/ai-action-state";
import { Button } from "@cofounderai/core/ui/button";
import { Fold } from "@cofounderai/core/ui/fold";
import { Input } from "@cofounderai/core/ui/input";
import { Label } from "@cofounderai/core/ui/label";
import { NativeSelect } from "@cofounderai/core/ui/native-select";
import { PasswordInput } from "@cofounderai/core/ui/password-input";
import { MAIL_PROVIDERS, MAIL_PROVIDER_IDS, providerOfHost, type MailProviderChoice } from "../../lib/campaigns/mail-providers";
import type { SenderMailboxView } from "../../lib/campaigns/mailbox";

type FormAction = (prevState: AiActionState, formData: FormData) => Promise<AiActionState>;

const DAY = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * DISC-CAMP-P0-02.6, "Sending from": pick the email provider, type the address and the
 * password, press Connect. The servers are filled in on the server from a fixed table and
 * are only asked for under "Another provider". Connect saves, checks that replies can be
 * read and sends one test message to the person's own account address; the mailbox is
 * verified only when the mail server accepts it. The password field always starts empty:
 * the stored password is never sent back to the page.
 */
export function MailboxForm({ mailbox, action, defaultLimit }: { mailbox: SenderMailboxView | null; action: FormAction; defaultLimit: number }) {
  const [provider, setProvider] = useState<MailProviderChoice | "">(mailbox ? providerOfHost(mailbox.smtpHost) : "");
  const [state, formAction] = useActionState<AiActionState, FormData>(action, null);
  const [pending, startTransition] = useTransition();

  // Submitting through `action` alone would empty every field when a connection fails.
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  };

  const known = provider && provider !== "auto" && provider !== "other" ? MAIL_PROVIDERS[provider] : null;
  const typed = mailbox && providerOfHost(mailbox.smtpHost) === "other" ? mailbox : null;
  const status =
    mailbox?.status === "verified"
      ? `Verified${mailbox.verifiedAt ? ` on ${DAY.format(new Date(mailbox.verifiedAt))}` : ""}. Emails go out from ${mailbox.fromEmail}.${mailbox.lastError ? ` ${mailbox.lastError}` : ""}`
      : mailbox?.status === "failed"
        ? `Not connected. ${mailbox.lastError ?? "The last test failed."}`
        : mailbox
          ? "Not connected yet."
          : null;

  return (
    <form action={formAction} onSubmit={submit} className="flex max-w-xl flex-col gap-4">
      {status && !state?.error ? <p className="text-sm">{status}</p> : null}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="mailbox-provider">Email provider</Label>
        <NativeSelect id="mailbox-provider" name="provider" required value={provider} onChange={(event) => setProvider(event.target.value as MailProviderChoice | "")}>
          <option value="" disabled>
            Choose your provider
          </option>
          {MAIL_PROVIDER_IDS.map((id) => (
            <option key={id} value={id}>
              {MAIL_PROVIDERS[id].label}
            </option>
          ))}
          <option value="auto">I&apos;m not sure, find it for me</option>
          <option value="other">Another provider</option>
        </NativeSelect>
      </div>

      {known?.steps ? (
        <div className="flex flex-col gap-2 rounded-lg bg-muted p-3 text-sm">
          {known.steps.length === 1 ? (
            <p>{known.steps[0]}</p>
          ) : (
            <ol className="flex list-decimal flex-col gap-1 pl-5">
              {known.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          )}
          {known.link ? (
            <a href={known.link.href} target="_blank" rel="noopener noreferrer" className="inline-flex w-fit items-center gap-1 font-medium text-primary hover:underline">
              {known.link.label}
              <ExternalLink className="size-3.5" aria-hidden="true" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          ) : null}
        </div>
      ) : null}

      <Field label="Email address" name="fromEmail" type="email" required defaultValue={mailbox?.fromEmail} autoComplete="off" />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="mailbox-password">
          {known?.passwordLabel ?? "Password"}
          {mailbox ? " (leave blank to keep the saved one)" : ""}
        </Label>
        <PasswordInput id="mailbox-password" name="password" required={!mailbox} autoComplete="new-password" />
      </div>

      {provider === "other" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <p className="text-sm text-muted-foreground sm:col-span-2">Your provider&apos;s help pages list these as SMTP and IMAP settings.</p>
          <Field label="Outgoing server (SMTP)" name="smtpHost" required defaultValue={typed?.smtpHost} placeholder="smtp.example.com" autoComplete="off" />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="mailbox-smtpPort">Port</Label>
            <NativeSelect id="mailbox-smtpPort" name="smtpPort" defaultValue={String(typed?.smtpPort ?? 465)}>
              <option value="465">465 (SSL/TLS)</option>
              <option value="587">587 (STARTTLS)</option>
            </NativeSelect>
          </div>
          <Field label="Incoming server (IMAP), to spot replies" name="imapHost" defaultValue={typed?.imapHost ?? ""} placeholder="imap.example.com" autoComplete="off" />
          <Field label="Username, if not the address" name="username" defaultValue={typed && typed.username !== typed.fromEmail ? typed.username : ""} autoComplete="off" />
        </div>
      ) : null}

      {mailbox ? (
        <Fold label="Name and daily limit" variant="ghost">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name people see" name="fromName" defaultValue={mailbox.fromName} autoComplete="off" />
            <Field label="Emails a day, at most" name="dailyLimit" type="number" defaultValue={String(mailbox.dailyLimit)} min={1} max={200} />
          </div>
        </Fold>
      ) : null}

      {state?.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" size="sm" className="self-start" disabled={pending} aria-busy={pending}>
        {pending ? "Connecting..." : "Connect"}
      </Button>
      <p className="text-xs text-muted-foreground">
        Connect sends one test email to you, and nothing to anyone else.{mailbox ? "" : ` At most ${defaultLimit} emails a day go out, within your provider's own rules.`}
      </p>
    </form>
  );
}

function Field({ label, name, ...props }: { label: string; name: string } & ComponentProps<typeof Input>) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`mailbox-${name}`}>{label}</Label>
      <Input id={`mailbox-${name}`} name={name} {...props} />
    </div>
  );
}
