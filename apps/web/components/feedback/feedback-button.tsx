"use client";

import { brandName } from "@cofounderai/core/lib/brand";
import { useState, useTransition, type FormEvent } from "react";
import type { FeedbackKind } from "@cofounderai/core/feedback/submit";
import { MessageSquarePlus } from "lucide-react";
import { toast } from "sonner";
import { useAppPathname } from "@cofounderai/core/shell/org-address-context";
import { Button } from "@cofounderai/core/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@cofounderai/core/ui/dialog";
import { Label } from "@cofounderai/core/ui/label";
import { RadioGroup, RadioGroupItem } from "@cofounderai/core/ui/radio-group";
import { Textarea } from "@cofounderai/core/ui/textarea";
import { submitFeedbackAction } from "./actions";

/**
 * PLATFORM-P1-19.1, 19.2: "Feedback / complaints" in the top bar of every signed-in page. It sits in the bar, not
 * floating over the page, so it never covers another control. On a phone the bar shows the icon
 * alone (a narrow tablet too), so the business's whole name still fits (PLATFORM-NAV-P0-03.5), and the menu carries
 * the same button with its word (`inMenu`).
 */
export function FeedbackButton({ businessId, inMenu = false }: { businessId: string | null; inMenu?: boolean }) {
  const page = useAppPathname() ?? "/";
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<FeedbackKind>("feedback");
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function send(event: FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        const result = await submitFeedbackAction({ kind, message, page, businessId });
        if (!result.ok) {
          setError(result.error);
          return;
        }
      } catch {
        setError("Your message wasn't sent. Check your connection and try again.");
        return;
      }
      // What was typed survives closing the box; only sending clears it.
      setMessage("");
      setKind("feedback");
      setOpen(false);
      toast.success(`Thank you. Your ${kind} was sent.`);
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label="Feedback / complaints"
          className={
            inMenu
              ? "h-10 w-full justify-start gap-2 border-sidebar-border bg-sidebar-accent text-sidebar-foreground hover:bg-sidebar-accent/80 hover:text-sidebar-foreground"
              : "size-9 shrink-0 gap-1.5 border-primary/40 bg-primary/5 p-0 text-primary hover:bg-primary/10 hover:text-primary md:w-auto md:px-3"
          }
        >
          <MessageSquarePlus className="size-4" aria-hidden="true" />
          <span className={inMenu ? undefined : "hidden md:inline"}>Feedback / complaints</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Send feedback or a complaint</DialogTitle>
          <DialogDescription>It goes to the {brandName()} team with your name and the page you&apos;re on.</DialogDescription>
        </DialogHeader>
        <form onSubmit={send} className="flex flex-col gap-4">
          <RadioGroup value={kind} onValueChange={(v) => setKind(v as FeedbackKind)} aria-label="What is it?" className="flex gap-6">
            {(["feedback", "complaint"] as const).map((k) => (
              <Label key={k} className="flex min-h-10 cursor-pointer items-center gap-2">
                <RadioGroupItem value={k} />
                {k === "complaint" ? "Complaint" : "Feedback"}
              </Label>
            ))}
          </RadioGroup>
          <Textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            aria-label={`Your ${kind}`}
            aria-invalid={Boolean(error)}
            placeholder={kind === "complaint" ? "What went wrong?" : "What works, what doesn't, what's missing?"}
            rows={5}
            maxLength={2000}
            required
          />
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="submit" disabled={pending || message.trim() === ""}>
              {pending ? "Sending…" : `Send ${kind}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
