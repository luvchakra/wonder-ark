"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@cofounderai/core/ui/button";
import { removeFromWaitlistAction } from "./actions";

export function RemoveFromWaitlist({ id, email }: { id: string; email: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="shrink-0 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-50"
      aria-label={`Remove ${email}`}
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await removeFromWaitlistAction(id);
          if (result.ok) toast.success("Removed from the waitlist.");
          else toast.error(result.error);
        })
      }
    >
      {pending ? "Removing…" : "Remove"}
    </Button>
  );
}
