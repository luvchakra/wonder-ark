import type { AiActionState } from "@cofounderai/core/actions/ai-action-state";
import { AiActionForm } from "../ai/ai-action-form";

/** DISC-LAUNCH-P0-02.1: the way across when the app read "who buys it" wrong. */
export function SwitchBuyers({ label, action }: { label: string; action: (state: AiActionState, formData: FormData) => Promise<AiActionState> }) {
  return <AiActionForm action={action} buttonLabel={label} pendingText="Changing..." buttonProps={{ variant: "link", className: "h-auto px-0" }} />;
}
