import { Input } from "@cofounderai/core/ui/input";
import { Label } from "@cofounderai/core/ui/label";
import { Check } from "lucide-react";
import type { AiActionState } from "@cofounderai/core/actions/ai-action-state";
import type { ProductProfile } from "../../lib/ai/schemas";
import type { IcpProfile } from "../../lib/icp/types";
import { LAUNCH_STEPS, launchStepIndex, type LaunchStage } from "../../lib/launch/stage";
import { AiActionForm } from "../ai/ai-action-form";

type FormAction = (state: AiActionState, formData: FormData) => Promise<AiActionState>;

/** Where the person is: four words, not links, since each step follows from the last. */
export function LaunchSteps({ stage }: { stage: LaunchStage }) {
  return <StepList steps={LAUNCH_STEPS} at={launchStepIndex(stage)} />;
}

export function StepList({ steps, at }: { steps: readonly string[]; at: number }) {
  return (
    <ol aria-label="Steps" className="grid grid-cols-4 gap-2">
      {steps.map((step, index) => (
        <li
          key={step}
          aria-current={index === at ? "step" : undefined}
          className={`flex min-w-0 items-center gap-1 border-t-2 pt-1.5 text-xs ${index <= at ? "border-primary font-medium" : "border-border text-muted-foreground"}`}
        >
          {index < at ? <Check className="size-3 shrink-0 text-primary" aria-label="Done" /> : null}
          <span className="truncate">{step}</span>
        </li>
      ))}
    </ol>
  );
}

export function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm break-words">{children}</dd>
    </div>
  );
}

/**
 * "Is this right?": what was read from the website, and the three things that decide who is
 * found and what the emails call the offering, ready to correct. The rest of the profile
 * stays on Setup.
 */
export function ConfirmProfile({ name, website, profile, icp, action }: { name: string; website: string; profile: ProductProfile; icp: IcpProfile; action: FormAction }) {
  const problems = icp.pain_points.slice(0, 3);
  return (
    <section aria-labelledby="confirm-heading" className="flex flex-col gap-4 rounded-xl border bg-card p-5">
      <div className="flex flex-col gap-1">
        <h2 id="confirm-heading" className="text-base font-medium">
          Is this right?
        </h2>
        <p className="text-xs text-muted-foreground">AI-generated from {website}. Correct anything that is off.</p>
      </div>
      <dl className="flex flex-col gap-3">
        <Fact label="What you sell">{profile.description}</Fact>
        <Fact label="Who buys it">{icp.description || icp.name}</Fact>
        {icp.roles.length > 0 ? <Fact label="Who decides">{icp.roles.slice(0, 4).join(", ")}</Fact> : null}
        {problems.length > 0 ? <Fact label="What they struggle with">{problems.join("; ")}</Fact> : null}
      </dl>
      <AiActionForm action={action} buttonLabel="Looks right, find companies" pendingText="Finding companies..." formClassName="flex w-full flex-col gap-3" wrapperClassName="flex flex-col gap-2" buttonProps={{ className: "self-start" }}>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="launch-name">What the emails call it</Label>
          <Input id="launch-name" name="name" defaultValue={name} maxLength={120} required />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="launch-industries">Kinds of company to find</Label>
          <Input id="launch-industries" name="industries" defaultValue={icp.industries.join("; ")} required />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="launch-places">Where (blank for anywhere)</Label>
          <Input id="launch-places" name="places" defaultValue={icp.geographies.join("; ")} />
        </div>
      </AiActionForm>
    </section>
  );
}

/** The companies the person approved, and how many of them can be emailed. */
export function approvedLine(approved: { hasEmail: boolean }[]): string | null {
  if (approved.length === 0) return null;
  const without = approved.filter((company) => !company.hasEmail).length;
  const chosen = `${approved.length} ${approved.length === 1 ? "company" : "companies"} chosen`;
  if (without === 0) return `${chosen}.`;
  if (without === approved.length) return `${chosen}. We found no email address for ${without === 1 ? "it" : "any of them"}.`;
  return `${chosen}. We found no email address for ${without} of them, so ${without === 1 ? "it is" : "they are"} left out.`;
}
