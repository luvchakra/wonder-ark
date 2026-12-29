import Link from "@cofounderai/core/navigation/link";
import { redirect } from "next/navigation";
import { FileCheck } from "lucide-react";
import { createClient } from "@cofounderai/core/db/server";
import { LEGAL_DOCUMENT_LABELS, canBeIgnored, getPendingLegalAcceptances } from "@cofounderai/core/privacy/legal-acceptance";
import { formatDate } from "@cofounderai/core/lib/format";
import { WonderArkLogo } from "@cofounderai/core/shell/wonderark-logo";
import { AcceptLegalButton } from "./accept-legal-button";
import { LEGAL_HREF, UpdateNotice } from "./update-notice";

/**
 * PLATFORM-P1-09.4 (Policy Acceptance Tracking): where the dashboard sends a signed-in user
 * who hasn't accepted the active Terms of Service or Privacy Policy -- a first sign-in that
 * didn't go through the email signup form, or a new version that requires acceptance.
 */
export const dynamic = "force-dynamic";

export default async function AcceptLegalPage() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect("/login");

  const pending = await getPendingLegalAcceptances();
  // An updated Privacy Policy alone is asked about in a bar inside the app instead.
  if (pending.length === 0 || canBeIgnored(pending)) redirect("/dashboard");
  // A document they never accepted is named in full, so the short update line is only for updates.
  const updated = pending.every((p) => p.ever_accepted);

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-md flex-col items-center justify-center gap-5 px-4 py-10 text-center">
      <WonderArkLogo variant="primary" size="xs" adaptive priority className="mb-3" />
      <FileCheck className="size-12 text-primary" aria-hidden="true" />
      {updated ? (
        <UpdateNotice documents={pending.map((p) => p.document)} />
      ) : (
        <>
          <h1 className="text-2xl font-semibold">Before you continue</h1>
          <ul className="flex w-full flex-col gap-3 text-left text-sm">
            {pending.map((p) => (
              <li key={p.version_id} className="rounded-xl border p-3">
                <Link href={LEGAL_HREF[p.document]} target="_blank" className="font-medium underline-offset-2 hover:underline">
                  {LEGAL_DOCUMENT_LABELS[p.document]}
                </Link>
                <span className="text-muted-foreground">
                  {" "}
                  · version {p.version}, {formatDate(p.published_at)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <AcceptLegalButton versionIds={pending.map((p) => p.version_id)} />
      <form action="/auth/sign-out" method="post">
        <button type="submit" className="text-sm text-muted-foreground underline-offset-2 hover:underline">
          Sign out instead
        </button>
      </form>
    </main>
  );
}
