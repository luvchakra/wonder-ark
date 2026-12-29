import Link from "@cofounderai/core/navigation/link";
import { FEEDBACK_PAGE_SIZE, listFeedback } from "@cofounderai/core/admin/platform-feedback";
import { Button } from "@cofounderai/core/ui/button";
import { ReasonActionDialog } from "../../reason-action-dialog";
import { FeedbackCard } from "./feedback-card";
import { setFeedbackEnabledAction } from "./actions";

/**
 * PLATFORM-P1-19.1: what users sent with the Feedback / complaints button, newest first, and the switch that
 * turns the button off for everyone. Messages are prose, so they are cards at every width.
 */
export default async function PlatformFeedbackPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const requested = Number((await searchParams).page);
  const page = Number.isInteger(requested) && requested > 0 && requested < 10_000 ? requested : 1;
  const { enabled, total, entries } = await listFeedback(page);
  const lastPage = Math.max(1, Math.ceil(total / FEEDBACK_PAGE_SIZE));

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Feedback / complaints</h1>
          <p className="text-sm text-zinc-400">
            {enabled ? "The Feedback / complaints button is on for every signed-in user." : "The Feedback / complaints button is off. Nobody sees the button or can send any."}
          </p>
        </div>
        <ReasonActionDialog
          trigger={
            <Button size="sm" variant={enabled ? "destructive" : "default"}>
              {enabled ? "Turn off feedback" : "Turn on feedback"}
            </Button>
          }
          title={enabled ? "Turn off feedback for everyone?" : "Turn feedback back on?"}
          description={
            enabled
              ? "The button goes from every page the next time it loads, and sending is refused at once. What was already sent stays here."
              : "Every signed-in user sees the Feedback / complaints button the next time a page loads."
          }
          confirmLabel={enabled ? "Turn off" : "Turn on"}
          destructive={enabled}
          successMessage={enabled ? "Feedback turned off." : "Feedback turned on."}
          action={setFeedbackEnabledAction.bind(null, !enabled)}
        />
      </div>

      {entries.length === 0 ? (
        <p className="rounded-2xl border border-zinc-800 p-6 text-center text-sm text-zinc-400">
          {total === 0 ? "No feedback or complaints yet. Messages appear here as soon as someone sends one." : "Nothing on this page."}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {entries.map((entry) => (
            <li key={entry.id}>
              <FeedbackCard entry={entry} />
            </li>
          ))}
        </ul>
      )}

      {lastPage > 1 ? (
        <nav aria-label="Feedback pages" className="flex items-center justify-between text-sm text-zinc-400">
          {page > 1 ? <Link href={`/platform/feedback?page=${Math.min(page - 1, lastPage)}`} className="underline hover:text-zinc-100">Newer</Link> : <span />}
          <span>
            Page {page} of {lastPage}
          </span>
          {page < lastPage ? <Link href={`/platform/feedback?page=${page + 1}`} className="underline hover:text-zinc-100">Older</Link> : <span />}
        </nav>
      ) : null}
    </div>
  );
}
