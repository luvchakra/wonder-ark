"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Circle, Loader2 } from "lucide-react";
import { Button } from "@cofounderai/core/ui/button";
import { isAiProviderFailure } from "@cofounderai/core/ai-providers/is-provider-failure";
import { AiErrorOptions } from "../errors/ai-error-options";
import type { LaunchStage } from "../../lib/launch/stage";

export type LaunchStep = { stage: LaunchStage; label: string };
type StepResult = { more: boolean; stage: LaunchStage; error?: string };

/**
 * DISC-LAUNCH-P0-01.1: runs the steps that need nobody, one short server call at a time, and
 * then shows the page where the person decides. It starts by itself only right after the
 * person's own press (`autoStart`); on a reload it waits for Continue, so a refresh never
 * spends AI credits again. A failed step says why and is tried again only when asked.
 */
export function LaunchRunner({
  steps,
  stage,
  autoStart,
  path,
  advance,
}: {
  steps: LaunchStep[];
  stage: LaunchStage;
  autoStart: boolean;
  /** This page's own address, without what started the run. */
  path: string;
  advance: () => Promise<StepResult>;
}) {
  const router = useRouter();
  const [current, setCurrent] = useState(stage);
  const [running, setRunning] = useState(autoStart);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  async function run() {
    if (busy.current) return;
    busy.current = true;
    setRunning(true);
    setError(null);
    try {
      for (;;) {
        const result = await advance();
        if (result.error) {
          setError(result.error);
          setRunning(false);
          return;
        }
        setCurrent(result.stage);
        if (!result.more) break;
      }
      router.replace(path);
      router.refresh();
    } catch {
      setError("The server didn't answer. What was finished is saved; press Try again to carry on.");
      setRunning(false);
    } finally {
      busy.current = false;
    }
  }

  const started = useRef(false);
  useEffect(() => {
    if (!autoStart || started.current) return;
    started.current = true;
    // A reload of this address must not run it again.
    window.history.replaceState(window.history.state, "", window.location.pathname);
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const at = steps.findIndex((step) => step.stage === current);
  const position = at < 0 ? steps.length : at;
  return (
    <section aria-label="Progress" className="flex flex-col gap-4 rounded-xl border bg-card p-5">
      <ul role="status" className="flex flex-col gap-3 text-sm">
        {steps.map((step, index) => (
          <li key={step.stage} className={index > position ? "flex items-center gap-2.5 text-muted-foreground" : "flex items-center gap-2.5"}>
            {index < position ? (
              <Check className="size-4 shrink-0 text-primary" aria-label="Done" />
            ) : index === position && running ? (
              <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-label="In progress" />
            ) : (
              <Circle className="size-4 shrink-0 text-muted-foreground" aria-label="Not started" />
            )}
            <span className="min-w-0 break-words">{step.label}</span>
          </li>
        ))}
      </ul>
      {running ? <p className="text-xs text-muted-foreground">This can take a minute or two. Keep this page open.</p> : null}
      {error ? (
        <div className="flex flex-col gap-2">
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
          {isAiProviderFailure(error) ? <AiErrorOptions /> : null}
        </div>
      ) : null}
      {running ? null : (
        <Button type="button" size="sm" className="self-start" onClick={() => void run()}>
          {error ? "Try again" : "Continue"}
        </Button>
      )}
    </section>
  );
}
