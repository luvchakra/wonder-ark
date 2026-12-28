"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@cofounderai/core/ui/button";
import { revokePilotInviteAction } from "./actions";

export function SwitchOffInvite({ id, label }: { id: string; label: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="shrink-0 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-50"
      aria-label={`Switch off ${label}`}
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await revokePilotInviteAction(id);
          if (result.ok) toast.success("Link switched off. People who already joined keep their access.");
          else toast.error(result.error);
        })
      }
    >
      {pending ? "Switching off…" : "Switch off"}
    </Button>
  );
}
