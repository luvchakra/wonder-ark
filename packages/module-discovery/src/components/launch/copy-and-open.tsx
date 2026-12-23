"use client";

import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { Button } from "@cofounderai/core/ui/button";

/**
 * DISC-LAUNCH-P0-02.2: puts a post on the clipboard and opens where it goes, in one press.
 * Pasting and posting stay the person's. The link opens even when the browser refuses the
 * copy, and this says so, so nothing is claimed that didn't happen.
 */
export function CopyAndOpen({ text, href, label }: { text: string; href: string; label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button asChild size="sm" variant="outline">
        <a href={href} target="_blank" rel="noreferrer" onClick={() => void copy()}>
          {label}
          <ExternalLink aria-hidden="true" />
        </a>
      </Button>
      <span role="status" className="text-xs text-muted-foreground">
        {state === "copied" ? "Copied. Paste it there." : state === "failed" ? "Couldn't copy: select the text above." : ""}
      </span>
    </div>
  );
}
