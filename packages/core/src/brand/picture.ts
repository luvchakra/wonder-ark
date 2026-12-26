/**
 * BRAND-14: reads an uploaded logo on the server, for the places that must carry the picture
 * itself: emails, and the link-preview image. Server-only.
 */
const MAX_BYTES = 1_000_000;
const TIMEOUT_MS = 4_000;

const cached = new Map<string, Buffer>();

/** Only our own storage is ever fetched: the address comes from a form. */
const isOurs = (url: string) => {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return Boolean(base) && url.startsWith(`${base}/storage/v1/object/public/platform-brand/`);
};

/** The uploaded picture's bytes, or null when it isn't ours or can't be read right now. */
export async function brandPicture(url: string): Promise<Buffer | null> {
  const known = cached.get(url);
  if (known) return known;
  if (!isOurs(url)) return null;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "error" });
    if (!response.ok) return null;
    const content = Buffer.from(await response.arrayBuffer());
    if (content.length === 0 || content.length > MAX_BYTES) return null;
    // Addresses are named by content, so a kept copy is never out of date.
    if (cached.size > 4) cached.clear();
    cached.set(url, content);
    return content;
  } catch {
    return null;
  }
}
