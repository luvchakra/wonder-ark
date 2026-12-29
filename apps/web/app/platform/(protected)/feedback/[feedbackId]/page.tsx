import { notFound } from "next/navigation";
import { getFeedback } from "@cofounderai/core/admin/platform-feedback";
import Link from "@cofounderai/core/navigation/link";
import { FeedbackCard } from "../feedback-card";

/** PLATFORM-P1-19.3: one message, where its WonderApps ticket links to. */
export default async function PlatformFeedbackMessagePage({ params }: { params: Promise<{ feedbackId: string }> }) {
  const entry = await getFeedback((await params).feedbackId);
  if (!entry) notFound();
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{entry.kind === "complaint" ? "Complaint" : "Feedback"}</h1>
      <FeedbackCard entry={entry} />
      <Link href="/platform/feedback" className="text-sm text-zinc-400 underline hover:text-zinc-100">
        All feedback and complaints
      </Link>
    </div>
  );
}
