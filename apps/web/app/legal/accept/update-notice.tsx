import Link from "@cofounderai/core/navigation/link";
import { LEGAL_DOCUMENT_LABELS, type LegalDocument } from "@cofounderai/core/privacy/legal-acceptance";

export const LEGAL_HREF = { terms: "/terms", privacy: "/privacy" } as const;

const LINK_CLASS = "text-primary underline underline-offset-2";

/**
 * PLATFORM-P1-09.4: the notice for a new version. One short line with the link and nothing
 * about what changed (owner, 2026-12-29); the details are on the linked page.
 */
export function UpdateNotice({ documents }: { documents: LegalDocument[] }) {
  if (documents.length === 1) {
    const document = documents[0];
    return (
      <h1 className="text-base font-semibold text-balance">
        We&apos;ve updated our {LEGAL_DOCUMENT_LABELS[document]}.{" "}
        <Link href={LEGAL_HREF[document]} target="_blank" className={LINK_CLASS}>
          {document === "terms" ? "Read them here" : "Read it here"}
        </Link>
        .
      </h1>
    );
  }
  return (
    <h1 className="text-base font-semibold text-balance">
      We&apos;ve updated our{" "}
      {documents.map((document, i) => (
        <span key={document}>
          {i > 0 ? " and " : null}
          <Link href={LEGAL_HREF[document]} target="_blank" className={LINK_CLASS}>
            {LEGAL_DOCUMENT_LABELS[document]}
          </Link>
        </span>
      ))}
      .
    </h1>
  );
}
