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

/** Where a sentence ends: after a whole word or a filled field, so "Pvt." and "e.g." don't count. */
const SENTENCE_END = /(?<=(?:[a-z]{3}|\}\}|[0-9)])[.!?])\s+(?=[A-Z{])/;
const LONG_PARAGRAPH = 320;

/** Breaks a paragraph too long to read easily into shorter ones, at the ends of its
 * sentences. The words don't change; a question that closes it stands on its own. */
function shorter(paragraph: string): string {
  const sentences = paragraph.split(SENTENCE_END);
  if (paragraph.length <= LONG_PARAGRAPH || sentences.length < 3) return paragraph;
  const question = sentences.at(-1)!.endsWith("?") ? sentences.pop()! : null;
  const out: string[] = [];
  for (const sentence of sentences) {
    const last = out.at(-1);
    if (last !== undefined && last.length + sentence.length < LONG_PARAGRAPH) out[out.length - 1] = `${last} ${sentence}`;
    else out.push(sentence);
  }
  return [...out, ...(question ? [question] : [])].join("\n\n");
}

export function asLetter(body: string, options: { firstName: boolean }): string {
  const lines = body.replace(/\r\n?/g, "\n").trim().split("\n");

  let start = lines.length;
  while (start > 0 && (SIGNATURE.test(lines[start - 1]!.trim()) || (!lines[start - 1]!.trim() && start < lines.length))) start -= 1;
  const signature = lines.slice(start).map((line) => line.trim()).filter(Boolean);
  const readable = (part: string[]) => part.map((line) => (/^\s*[-*•]/.test(line) || line.includes("**") ? line : shorter(line))).join("\n");
  let text = readable(lines.slice(0, start)).trimEnd();
  if (signature.length > 0 && text) {
    const above = text.split("\n").at(-1)!.trim();
    text = CLOSING.test(above) ? `${text}\n${signature.join("\n")}` : `${text}\n\nBest regards,\n${signature.join("\n")}`;
  } else {
    text = readable(lines);
  }

  return GREETING.test(text) ? text : `${options.firstName ? "Hi {{first_name}}," : "Hello,"}\n\n${text}`;
}

/** Signs once when the From name is the business's own name ("WonderApps", "Wonder Apps"). */
export function oneName(body: string): string {
  const lines = body.split("\n");
  const plain = (line: string | undefined) => (line ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  return lines.length > 1 && plain(lines.at(-1)) && plain(lines.at(-1)) === plain(lines.at(-2)) ? [...lines.slice(0, -2), lines.at(-1)].join("\n") : body;
}
