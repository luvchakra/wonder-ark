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
import { Label } from "@cofounderai/core/ui/label";
import { NativeSelect } from "@cofounderai/core/ui/native-select";
import { Textarea } from "@cofounderai/core/ui/textarea";
import { setLaunchFeatureAction } from "./actions";

const FIELD_CLASS = "border-zinc-700 bg-zinc-950/60 text-zinc-50 placeholder:text-zinc-500";

type Audience = "off" | "named" | "everyone";

/** PLATFORM-P1-16.1 -- who sees one launch feature: nobody, named businesses, or everyone. */
export function LaunchFeatureDialog({
  featureKey,
  name,
  on,
  status,
  named,
  slugs: savedSlugs,
}: {
  featureKey: string;
  name: string;
  on: boolean;
  status: string;
  named: boolean;
  slugs: string;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const current: Audience = !on ? "off" : named ? "named" : "everyone";
  const [audience, setAudience] = useState<Audience>(current);
  const [slugs, setSlugs] = useState(savedSlugs);
  const [reason, setReason] = useState("");

  function reset(next: boolean) {
    setOpen(next);
    setAudience(current);
    setSlugs(savedSlugs);
    setReason("");
  }

  function save() {
    startTransition(async () => {
      const result = await setLaunchFeatureAction({ key: featureKey, audience, businessSlugs: slugs, reason });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(audience === "off" ? `${name} is hidden.` : `${name} is on for ${audience === "everyone" ? "everyone" : "the businesses you named"}.`);
      setOpen(false);
      setReason("");
    });
  }

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`${name}: ${status}. Change`}
          className={`shrink-0 border border-zinc-700 hover:bg-zinc-800 hover:text-zinc-50 ${on ? "text-emerald-400" : "text-zinc-400"}`}
        >
          {status}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg border-zinc-800 bg-zinc-900 text-zinc-50">
        <DialogHeader>
          <DialogTitle>{name}</DialogTitle>
          <DialogDescription className="text-zinc-400">
            Hiding it deletes nothing. Businesses see a change the next time they load the app.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="launch-audience" className="text-zinc-300">
              Who sees it
            </Label>
            <NativeSelect
              id="launch-audience"
              value={audience}
              onChange={(e) => setAudience(e.target.value as Audience)}
              className={FIELD_CLASS}
            >
              <option value="off">Nobody (hidden)</option>
              <option value="named">Only businesses I name</option>
              <option value="everyone">Everyone</option>
            </NativeSelect>
          </div>
          {audience === "named" ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="launch-businesses" className="text-zinc-300">
                Businesses
              </Label>
              <Textarea
                id="launch-businesses"
                value={slugs}
                onChange={(e) => setSlugs(e.target.value)}
                placeholder="The name in the business's address, one per line"
                className={FIELD_CLASS}
                rows={3}
              />
            </div>
          ) : null}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="launch-reason" className="text-zinc-300">
              Reason (required)
            </Label>
            <Textarea
              id="launch-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className={FIELD_CLASS}
              rows={2}
            />
          </div>
        </div>
        <DialogFooter>
          <Button type="button" disabled={pending || reason.trim().length === 0} onClick={save}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
