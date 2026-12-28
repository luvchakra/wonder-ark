import { emailBlocks, type Inline } from "@cofounderai/core/email/blocks";
import { textOn } from "@cofounderai/core/email/render";

const inline = (parts: Inline[]) => parts.map(({ text, bold }, at) => (bold ? <strong key={at}>{text}</strong> : <span key={at}>{text}</span>));

/** An email's text with its bold and bullet points, from the parser the sent email uses. */
export function EmailBody({ body }: { body: string }) {
  return (
    <div className="flex flex-col gap-3 text-sm break-words">
      {emailBlocks(body).map(({ kind, lines }, at) =>
        kind === "bullets" ? (
          <ul key={at} className="flex list-disc flex-col gap-1 pl-5">
            {lines.map((line, n) => (
              <li key={n}>{inline(line)}</li>
            ))}
          </ul>
        ) : (
          <p key={at}>
            {lines.map((line, n) => (
              <span key={n}>
                {n > 0 ? <br /> : null}
                {inline(line)}
              </span>
            ))}
          </p>
        ),
      )}
    </div>
  );
}

export type ShownLook = { name: string; logoUrl: string | null; color: string | null; website: string | null };

/** The email as the reader gets it: the logo or name, the text, the reply button and the
 * footer (DISC-CAMP-P0-03.5). Nothing in it can be pressed. */
export function EmailPicture({ body, look }: { body: string; look: ShownLook }) {
  const button = look.color ?? "#18181b";
  return (
    <div className="overflow-hidden rounded-lg border bg-white text-zinc-800" style={look.color ? { borderTop: `4px solid ${look.color}` } : undefined}>
      <div className="border-b px-4 py-3">
        {look.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- an uploaded picture, known only at run time
          <img src={look.logoUrl} alt={look.name} className="h-10 w-auto max-w-60 object-contain object-left" />
        ) : (
          <span className="text-lg font-bold text-zinc-900">{look.name}</span>
        )}
      </div>
      <div className="flex flex-col items-start gap-4 p-4">
        <EmailBody body={body} />
        <span className="rounded-md px-4 py-2 text-sm font-semibold" style={{ backgroundColor: button, color: textOn(button) }}>
          Reply to this email
        </span>
      </div>
      <p className="border-t px-4 py-3 text-xs text-zinc-500">
        {[look.name, look.website?.replace(/^https?:\/\//, ""), "Unsubscribe"].filter(Boolean).join(" · ")}
      </p>
    </div>
  );
}
