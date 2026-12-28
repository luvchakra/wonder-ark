"use client";

import { useRef, useState } from "react";
import { mainColor, toPng } from "@cofounderai/core/brand/to-png";
import type { AiActionState } from "@cofounderai/core/actions/ai-action-state";
import { Button } from "@cofounderai/core/ui/button";
import { Label } from "@cofounderai/core/ui/label";
import { AiActionForm } from "../ai/ai-action-form";

/** Shown 40px high at most 240px wide in an email; doubled for sharp screens. */
const BOX = { width: 480, height: 80 };
const DEFAULT_COLOR = "#18181b";

/**
 * DISC-CAMP-P0-03.5: the logo and colour of one offering's emails. Two things to choose:
 * picking a logo also picks its main colour, which can then be changed. The picture is
 * made a small PNG here, so any file the browser can show works.
 */
export function EmailLookForm({
  logoUrl,
  color,
  action,
}: {
  logoUrl: string | null;
  color: string | null;
  action: (prev: AiActionState, formData: FormData) => Promise<AiActionState>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<{ blob: Blob; url: string } | null>(null);
  const [removed, setRemoved] = useState(false);
  const [shade, setShade] = useState(color ?? DEFAULT_COLOR);
  const [problem, setProblem] = useState<string | null>(null);
  const shown = picked?.url ?? (removed ? null : logoUrl);

  async function pick(file: File | undefined) {
    if (!file) return;
    setProblem(null);
    try {
      const { blob, canvas } = await toPng(file, { box: BOX });
      const found = mainColor(canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data);
      setPicked({ blob, url: canvas.toDataURL("image/png") });
      setRemoved(false);
      if (found) setShade(found);
    } catch {
      setProblem("That file couldn't be read as a picture.");
    } finally {
      if (input.current) input.current.value = "";
    }
  }

  return (
    <AiActionForm
      action={async (prev, formData) => {
        if (picked) formData.set("logo", picked.blob, "logo.png");
        formData.set("removeLogo", !picked && removed ? "1" : "");
        // Untouched and never set: no colour is saved, and the email keeps its plain look.
        formData.set("color", color === null && shade === DEFAULT_COLOR ? "" : shade);
        return action(prev, formData);
      }}
      buttonLabel="Save logo and colour"
      pendingText="Saving..."
      formClassName="flex flex-col items-start gap-3"
      buttonProps={{ variant: "outline" }}
    >
      <div className="flex flex-wrap items-center gap-3">
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element -- an uploaded picture, known only at run time
          <img src={shown} alt="The logo in your emails" className="h-10 w-auto max-w-60 rounded border bg-white object-contain p-1" />
        ) : (
          <span className="text-sm text-muted-foreground">No logo: emails show the name.</span>
        )}
        <input ref={input} type="file" accept="image/*" aria-label="Logo" className="sr-only" tabIndex={-1} onChange={(event) => void pick(event.target.files?.[0])} />
        <Button type="button" size="sm" variant="outline" onClick={() => input.current?.click()}>
          {shown ? "Replace logo" : "Choose logo"}
        </Button>
        {shown ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setPicked(null);
              setRemoved(true);
            }}
          >
            Remove
          </Button>
        ) : null}
      </div>
      <div className="flex items-center gap-2">
        <Label htmlFor="email-color">Colour</Label>
        <input id="email-color" type="color" value={shade} onChange={(event) => setShade(event.target.value)} className="h-9 w-12 cursor-pointer rounded border bg-background p-1" />
      </div>
      {problem ? (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">Used in every campaign email of this offering. A small, simple logo is best for a first email.</p>
      )}
    </AiActionForm>
  );
}
