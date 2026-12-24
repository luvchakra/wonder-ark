"use client";

import { useTransition } from "react";
import { Button } from "@cofounderai/core/ui/button";
import { toast } from "@cofounderai/core/ui/sonner";

/** Gives a draft its number and today's date without emailing it. */
export function IssueInvoiceButton({ issueAction }: { issueAction: () => Promise<{ error: string } | void> }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      size="sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await issueAction();
          if (result && "error" in result) toast.error(result.error);
        })
      }
    >
      {pending ? "Issuing..." : "Issue invoice"}
    </Button>
  );
}
