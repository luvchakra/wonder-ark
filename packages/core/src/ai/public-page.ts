import { resolveSafeHost, type HostLookup } from "../email/host-guard";

/**
 * DISC-LAUNCH-P0-01.1: the one way this server opens a web address someone typed or a page
 * linked to. The address decides where the server connects, so it must be a normal web port
 * on a host that resolves to public addresses only, checked again on every redirect: a public
 * page can otherwise send the reader to this platform's own network or a cloud metadata
 * address, and what it says would come back as "findings". What is read is capped.
 *
 * Known limit: the name is resolved again by the connection itself, so a name that changes
 * its answer between the two is not caught here.
 */
export type PageDeps = { lookup?: HostLookup; fetch?: typeof fetch };
export type OpenedPage = { url: string; status: number; contentType: string; text: string };

const MAX_REDIRECTS = 5;
export const MAX_PAGE_BYTES = 1_500_000;

export async function isPublicWebsite(url: string, deps: PageDeps = {}): Promise<boolean> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.port || parsed.username || parsed.password) return false;
  // The port argument only satisfies the shared guard; the host check is what is used.
  return (await resolveSafeHost(parsed.hostname, 465, [465], deps.lookup)).ok;
}

/** Reads the body up to the cap and drops the rest, so an endless page can't fill memory. */
async function readCapped(response: Response): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (let size = 0; size < MAX_PAGE_BYTES; ) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    text += decoder.decode(value.subarray(0, MAX_PAGE_BYTES - size), { stream: true });
    size += value.length;
  }
  await reader.cancel().catch(() => undefined);
  return text;
}

/** Opens a public page. Throws when it isn't public, redirects too often or can't be reached. */
export async function openPublicPage(
  url: string,
  options: { headers: Record<string, string>; timeoutMs: number },
  deps: PageDeps = {},
): Promise<OpenedPage> {
  const get = deps.fetch ?? fetch;
  const signal = AbortSignal.timeout(options.timeoutMs);
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (!(await isPublicWebsite(current, deps))) throw new Error("the address is not a public website");
    const response = await get(current, { redirect: "manual", signal, headers: options.headers });
    const location = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
    if (!location) return { url: current, status: response.status, contentType: response.headers.get("content-type") ?? "", text: response.ok ? await readCapped(response) : "" };
    current = new URL(location, current).toString();
  }
  throw new Error("the address redirects too many times");
}
