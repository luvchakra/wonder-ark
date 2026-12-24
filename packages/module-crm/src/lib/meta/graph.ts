/** The one Graph API version every Meta call uses (WhatsApp, Instagram, Messenger). Meta
 * retires a version about two years after release: v25.0 is listed until July 2028
 * (developers.facebook.com/docs/graph-api/changelog/versions). */
export const GRAPH_API_BASE = "https://graph.facebook.com/v25.0";

/** Meta's own explanation from a failed Graph API call, or null. Never the raw body, which
 * could echo request details into an error shown on screen. */
export async function readGraphError(response: Response): Promise<{ message: string | null; code: number | null }> {
  const body = (await response.json().catch(() => null)) as { error?: { message?: string; code?: number } } | null;
  return { message: body?.error?.message ?? null, code: body?.error?.code ?? null };
}
