"use client";

import { useState, useTransition } from "react";
import { Mail } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@cofounderai/core/ui/alert-dialog";
import { Button } from "@cofounderai/core/ui/button";
import { toast } from "@cofounderai/core/ui/sonner";

/** Names the address before anything goes out: an email can't be called back. */
export function EmailInvoiceButton({
  customerEmail,
  emailAction,
}: {
  customerEmail: string | null;
  emailAction: () => Promise<{ to: string } | { error: string }>;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <>
      <Button type="button" size="sm" disabled={pending} onClick={() => setOpen(true)}>
        <Mail className="size-4" aria-hidden="true" />
        {pending ? "Sending..." : "Email to customer"}
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{customerEmail ? "Email this invoice?" : "No email address"}</AlertDialogTitle>
            <AlertDialogDescription>
              {customerEmail
                ? `A link to this invoice goes to ${customerEmail}.`
                : "This customer has no email address. Add one under Customers first."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Close</AlertDialogCancel>
            {customerEmail ? (
              <AlertDialogAction
                onClick={() =>
                  startTransition(async () => {
                    const result = await emailAction();
                    if ("error" in result) toast.error(result.error);
                    else toast.success(`Invoice sent to ${result.to}.`);
                  })
                }
              >
                Send
              </AlertDialogAction>
            ) : null}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
