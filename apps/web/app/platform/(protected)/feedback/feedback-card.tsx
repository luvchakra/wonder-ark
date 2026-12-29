import type { FeedbackEntry } from "@cofounderai/core/admin/platform-feedback";
import { Badge } from "@cofounderai/core/ui/badge";

/** One message, on the list and on its own page. */
export function FeedbackCard({ entry }: { entry: FeedbackEntry }) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-zinc-800 p-4">
      <Badge variant={entry.kind === "complaint" ? "destructive" : "secondary"} className="self-start">
        {entry.kind === "complaint" ? "Complaint" : "Feedback"}
      </Badge>
      <p className="text-sm break-words whitespace-pre-wrap text-zinc-100">{entry.message}</p>
      <p className="text-xs break-words text-zinc-400">
        {[
          entry.sender ? [entry.sender.name, entry.sender.email].filter(Boolean).join(", ") || "Unknown user" : "Deleted account",
          entry.businessName,
          `${new Date(entry.createdAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC`,
          entry.ticket ? `Ticket ${entry.ticket}` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {entry.page ? <p className="font-mono text-xs break-all text-zinc-500">{entry.page}</p> : null}
    </div>
  );
}
