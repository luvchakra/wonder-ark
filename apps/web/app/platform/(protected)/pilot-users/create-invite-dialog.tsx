"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@cofounderai/core/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@cofounderai/core/ui/dialog";
import { Input } from "@cofounderai/core/ui/input";
import { Label } from "@cofounderai/core/ui/label";
import { createPilotInviteAction } from "./actions";

const FIELD_CLASS = "border-zinc-700 bg-zinc-950/60 text-zinc-50 placeholder:text-zinc-500";

/** PLATFORM-P1-21.3 -- makes a link, then shows it once. */
export function CreateInviteDialog() {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [maxUses, setMaxUses] = useState("");
  const [lastDay, setLastDay] = useState("");
  const [url, setUrl] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function change(next: boolean) {
    setOpen(next);
    setLabel("");
    setMaxUses("");
    setLastDay("");
    setUrl(null);
  }

  function create() {
    startTransition(async () => {
      const result = await createPilotInviteAction({ label, maxUses, lastDay });
      if (result.ok) setUrl(result.url);
      else toast.error(result.error);
    });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url!);
      toast.success("Link copied.");
    } catch {
      toast.error("Couldn't copy. Select the link and copy it yourself.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild>
        <Button size="sm">Create invite link</Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg border-zinc-800 bg-zinc-900 text-zinc-50">
        <DialogHeader>
          <DialogTitle>{url ? "Copy the link now" : "Create invite link"}</DialogTitle>
          <DialogDescription className="text-zinc-400">
            {url
              ? "It isn't shown again. If you lose it, switch it off and make another."
              : "Anyone with the link can sign up as a pilot user."}
          </DialogDescription>
        </DialogHeader>
        {url ? (
          <Input readOnly value={url} aria-label="Invite link" className={FIELD_CLASS} onFocus={(e) => e.currentTarget.select()} />
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="pilot-label" className="text-zinc-300">
                Who it&apos;s for
              </Label>
              <Input id="pilot-label" value={label} maxLength={100} onChange={(e) => setLabel(e.target.value)} className={FIELD_CLASS} />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pilot-max" className="text-zinc-300">
                  Most people (optional)
                </Label>
                <Input id="pilot-max" type="number" min={1} max={1000} value={maxUses} onChange={(e) => setMaxUses(e.target.value)} className={FIELD_CLASS} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pilot-last-day" className="text-zinc-300">
                  Last day (optional)
                </Label>
                <Input id="pilot-last-day" type="date" value={lastDay} onChange={(e) => setLastDay(e.target.value)} className={`${FIELD_CLASS} [color-scheme:dark]`} />
              </div>
            </div>
          </div>
        )}
        <DialogFooter>
          {url ? (
            <Button type="button" onClick={copy}>
              Copy link
            </Button>
          ) : (
            <Button type="button" disabled={pending || label.trim() === ""} onClick={create}>
              {pending ? "Creating…" : "Create link"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
