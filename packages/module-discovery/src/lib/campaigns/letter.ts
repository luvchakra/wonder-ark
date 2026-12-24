/**
 * DISC-CAMP-P0-03.3: the letter around an AI-written email: a greeting first, and a
 * closing line above the sender's name. Pure, and applied when an email is composed, so
 * a series written before this existed gets it too, and the preview, the test and the
 * real send all show the same thing.
 *
 * Works on the template, before its fields are filled, so a prospect's stored values are
 * never mistaken for a greeting or a signature. Whatever the text already has is kept.
 */
const GREETING = /^(hi|hello|hey|dear|greetings|good (morning|afternoon|evening)|namaste)\b/i;
const CLOSING = /^(((best|kind|warm|warmest|many) )?(regards|wishes|thanks)|best|thank you|sincerely|yours (sincerely|truly|faithfully)|cheers)[,.!]?$/i;
/** A line that is only the sender's and business's names. */
const SIGNATURE = /^(\{\{\s*(sender_name|business_name)\s*\}\}[\s,|]*)+$/i;

export function asLetter(body: string, options: { firstName: boolean }): string {
  const lines = body.replace(/\r\n?/g, "\n").trim().split("\n");

  let start = lines.length;
  while (start > 0 && (SIGNATURE.test(lines[start - 1]!.trim()) || (!lines[start - 1]!.trim() && start < lines.length))) start -= 1;
  const signature = lines.slice(start).map((line) => line.trim()).filter(Boolean);
  let text = lines.slice(0, start).join("\n").trimEnd();
  if (signature.length > 0 && text) {
    const above = text.split("\n").at(-1)!.trim();
    text = CLOSING.test(above) ? `${text}\n${signature.join("\n")}` : `${text}\n\nBest regards,\n${signature.join("\n")}`;
  } else {
    text = lines.join("\n");
  }

  return GREETING.test(text) ? text : `${options.firstName ? "Hi {{first_name}}," : "Hello,"}\n\n${text}`;
}
