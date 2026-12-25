"use client";

import { useState } from "react";
import { FileText, Paperclip } from "lucide-react";
import { AiActionForm } from "../ai/ai-action-form";
import { AutoPopulateStartButton } from "./auto-populate-start-button";
import { EditableText } from "./editable-text";
import { KnowledgeSourceCard } from "../knowledge/knowledge-source-card";
import { FileInput } from "@cofounderai/core/ui/file-input";
import { SubmitButton } from "@cofounderai/core/ui/submit-button";
import { Input } from "@cofounderai/core/ui/input";
import { Textarea } from "@cofounderai/core/ui/textarea";
import { CollapsibleCard } from "../ui/collapsible-card";
import { ExpandableBox } from "../ui/expandable-box";
import type { AiActionState } from "@cofounderai/core/actions/ai-action-state";
import type { Product, RenameActionState } from "../../lib/tenancy/types";
import type { ProductKnowledge } from "../../lib/knowledge/types";
import type { AiApprovalMode } from "../../lib/ai-approval/types";
import { AiApprovalModeLine } from "../ai-approval/ai-approval-mode-line";

type BoundAction = (prevState: AiActionState, formData: FormData) => Promise<AiActionState>;
type RenameAction = (prevState: RenameActionState, formData: FormData) => Promise<RenameActionState>;

/**
 * Everything on the product Overview page below the header -- moved out of page.tsx
 * (a Server Component) into one client component so "Let AI Auto-Populate Info" can
 * disable every other actionable control here while it runs (item #2 of a UX pass):
 * the whole point of that button is to research the website and rewrite the product
 * profile, so editing the website/description, regenerating the profile by hand, or
 * touching knowledge sources mid-run would race the very data it's populating. A native
 * `<fieldset disabled>` around everything else does this for free -- every button/input/
 * textarea/form here is a real form control, so the browser disables (and each already
 * has its own `disabled:` Tailwind styling for) all of them without threading a `disabled`
 * prop through each child component individually.
 */
export function ProductOverviewShell({
  product,
  sources,
  websiteAction,
  descriptionAction,
  generateProfileAction,
  addFileAction,
  addTextAction,
  updateSourceAction,
  deleteSourceAction,
  nextHref,
  aiApprovalMode,
  aiApprovalSettingsHref,
}: {
  product: Product;
  sources: ProductKnowledge[];
  websiteAction: RenameAction;
  descriptionAction: RenameAction;
  generateProfileAction: BoundAction;
  addFileAction: (formData: FormData) => void | Promise<void>;
  addTextAction: (formData: FormData) => void | Promise<void>;
  updateSourceAction: (
    sourceId: string,
    prevState: RenameActionState,
    formData: FormData,
  ) => Promise<RenameActionState>;
  deleteSourceAction: (sourceId: string) => Promise<{ error: string } | { success: true }>;
  nextHref: string;
  /** DISC-AI-APPROVAL-01: shown only -- each auto-populate step reads the mode itself. */
  aiApprovalMode: AiApprovalMode;
  aiApprovalSettingsHref: string;
}) {
  const [isPopulating, setIsPopulating] = useState(false);
  const profile = product.product_profile;

  return (
    <fieldset disabled={isPopulating} className="m-0 flex flex-col gap-8 border-0 p-0">
      <section className="flex flex-col gap-1">
        <EditableText
          value={product.website}
          action={websiteAction}
          placeholder="Add a website"
          textClassName="text-sm"
        />
        <AutoPopulateStartButton
          action={generateProfileAction}
          disabled={!product.website}
          disabledReason="Add a website first"
          nextHref={nextHref}
          onPendingChange={setIsPopulating}
        />
        <AiApprovalModeLine mode={aiApprovalMode} settingsHref={aiApprovalSettingsHref} />
      </section>

      <section className="flex flex-col gap-2">
        <EditableText
          value={product.description}
          action={descriptionAction}
          placeholder="Add a description for this offering"
          multiline
          textClassName="text-sm text-muted-foreground"
        />
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-medium">Offering profile</h2>
          <AiActionForm
            action={generateProfileAction}
            buttonLabel="Regenerate"
            pendingText="Generating..."
            buttonProps={{ variant: "ghost", disabled: !product.website }}
          >
            <input type="hidden" name="force" value="true" />
          </AiActionForm>
        </div>

        {!product.website ? (
          <p className="text-sm text-muted-foreground">
            Add a website above first -- the profile is researched from it.
          </p>
        ) : !profile ? (
          <p className="text-sm text-muted-foreground">
            Not generated yet. Click &quot;Regenerate&quot; to have AI research the
            website.
          </p>
        ) : (
          <ExpandableBox collapsedHeight={240}>
            <dl className="flex flex-col gap-3 text-sm">
              <div>
                <dt className="font-medium">Category</dt>
                <dd className="text-muted-foreground">{profile.category}</dd>
              </div>
              <div>
                <dt className="font-medium">Problem</dt>
                <dd className="text-muted-foreground">{profile.problem}</dd>
              </div>
              <div>
                <dt className="font-medium">Solution</dt>
                <dd className="text-muted-foreground">{profile.solution}</dd>
              </div>
              {profile.features.length > 0 ? (
                <div>
                  <dt className="font-medium">Features</dt>
                  <dd className="text-muted-foreground">{profile.features.join(", ")}</dd>
                </div>
              ) : null}
              {profile.differentiators.length > 0 ? (
                <div>
                  <dt className="font-medium">Differentiators</dt>
                  <dd className="text-muted-foreground">
                    {profile.differentiators.join(", ")}
                  </dd>
                </div>
              ) : null}
              {profile.target_industries.length > 0 ? (
                <div>
                  <dt className="font-medium">Target industries</dt>
                  <dd className="text-muted-foreground">
                    {profile.target_industries.join(", ")}
                  </dd>
                </div>
              ) : null}
              {profile.target_roles.length > 0 ? (
                <div>
                  <dt className="font-medium">Target roles</dt>
                  <dd className="text-muted-foreground">
                    {profile.target_roles.join(", ")}
                  </dd>
                </div>
              ) : null}
              {profile.use_cases.length > 0 ? (
                <div>
                  <dt className="font-medium">Use cases</dt>
                  <dd className="text-muted-foreground">{profile.use_cases.join(", ")}</dd>
                </div>
              ) : null}
              <div>
                <dt className="font-medium">Pricing</dt>
                <dd className="text-muted-foreground">
                  {profile.pricing_summary ?? "Not mentioned in sources"}
                </dd>
              </div>
              <div>
                <dt className="font-medium">Competitive positioning</dt>
                <dd className="text-muted-foreground">{profile.competitive_positioning}</dd>
              </div>
              <div>
                <dt className="font-medium">Confidence</dt>
                <dd className="text-muted-foreground">
                  {Math.round(profile.confidence * 100)}%
                </dd>
              </div>
            </dl>
          </ExpandableBox>
        )}
      </section>

      <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:p-5">
        <div>
          <h2 className="font-medium">Knowledge sources</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Extra context (files or pasted text) the AI reads alongside the website when
            researching this offering.
          </p>
        </div>

        {sources.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
            No sources yet -- add a file or paste some text below.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {sources.map((source) => (
              <KnowledgeSourceCard
                key={source.id}
                sourceName={source.source_name}
                sourceType={source.source_type}
                content={source.content}
                updateAction={updateSourceAction.bind(null, source.id)}
                deleteAction={deleteSourceAction.bind(null, source.id)}
              />
            ))}
          </div>
        )}

        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="flex-1">
            <CollapsibleCard
              label={
                <span className="flex items-center gap-2">
                  <Paperclip className="size-4 text-muted-foreground" aria-hidden="true" />
                  Add a file
                </span>
              }
            >
              <form action={addFileAction} className="flex flex-col gap-3">
                <FileInput
                  name="file"
                  multiple
                  required
                  accept=".pdf,.doc,.docx,.txt,.md,image/*"
                  className="text-sm text-muted-foreground file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-foreground hover:file:bg-accent"
                />
                <p className="text-xs text-muted-foreground">
                  Select multiple files at once. PDF and Word documents are read for AI context;
                  images and other files are attached for reference only.
                </p>
                <SubmitButton size="sm" className="self-start" pendingText="Uploading...">
                  Upload
                </SubmitButton>
              </form>
            </CollapsibleCard>
          </div>

          <div className="flex-1">
            <CollapsibleCard
              label={
                <span className="flex items-center gap-2">
                  <FileText className="size-4 text-muted-foreground" aria-hidden="true" />
                  Add text
                </span>
              }
            >
              <form action={addTextAction} className="flex flex-col gap-3">
                <Input name="sourceName" placeholder="Source name (optional)" />
                <Textarea
                  name="content"
                  placeholder="Paste or write anything about this offering"
                  rows={4}
                  required
                />
                <SubmitButton size="sm" className="self-start" pendingText="Adding...">
                  Add
                </SubmitButton>
              </form>
            </CollapsibleCard>
          </div>
        </div>
      </section>
    </fieldset>
  );
}
