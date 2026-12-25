"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Button } from "@cofounderai/core/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@cofounderai/core/ui/dialog";
import { Input } from "@cofounderai/core/ui/input";
import { Label } from "@cofounderai/core/ui/label";
import type { PlatformTestEmailResult } from "@cofounderai/core/admin/platform-email-test";
import { sendPlatformTestEmailAction } from "./actions";

/** PLATFORM-P1-14.4: one test message through the saved mailbox. The outcome stays in the
 * dialog, because a failure's reason is what the person came for. */
export function TestEmailDialog() {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<PlatformTestEmailResult | null>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const to = String(new FormData(event.currentTarget).get("to") ?? "");
    setResult(null);
    startTransition(async () => {
      try {
        setResult(await sendPlatformTestEmailAction({ to }));
      } catch {
        // The request itself broke, so whether the email went is not known.
        setResult({ status: "unknown", reason: "The connection was lost before the result came back. Check the inbox before trying again." });
      }
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setResult(null);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="shrink-0 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-50">
          Send test email
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md border-zinc-800 bg-zinc-900 text-zinc-50">
        <DialogHeader>
          <DialogTitle>Send test email</DialogTitle>
          <DialogDescription className="text-zinc-400">
            Uses the mailbox saved here. Sign-up and password-reset emails are sent by Supabase with its own mailbox settings, so
            this doesn&apos;t test those.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="platform-test-email" className="text-zinc-300">
              Send to
            </Label>
            <Input
              id="platform-test-email"
              name="to"
              type="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              className="border-zinc-700 bg-zinc-950/60 text-zinc-50 placeholder:text-zinc-500"
            />
          </div>
          {result ? (
            result.status === "sent" ? (
              <p role="status" className="break-words text-sm text-emerald-300">
                The mail server accepted it for {result.to}, from {result.from}. Check the inbox and spam folder.
              </p>
            ) : (
              <p role="alert" className={result.status === "failed" ? "text-sm text-red-400" : "text-sm text-amber-300"}>
                {result.reason}
              </p>
            )
          ) : null}
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Sending…" : "Send"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
