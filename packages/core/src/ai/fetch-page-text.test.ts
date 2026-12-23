/** DISC-LAUNCH-P0-02.1: a page's text reaches the model as a person would read it. */
import { afterEach, expect, it, vi } from "vitest";
import { fetchPageText } from "./fetch-page-text";

afterEach(() => vi.unstubAllGlobals());

it("decodes entities and keeps each link's address", async () => {
  vi.stubGlobal("fetch", async () => new Response("<p>&ldquo;how do we know?&rdquo; it&#39;s &#127872; &#0; 5 &amp;lt; 6</p><a href='/parents'>Our promises</a>"));
  expect(await fetchPageText("https://example.com", { lookup: async () => [{ address: "93.184.216.34", family: 4 }] })).toBe('"how do we know?" it\'s 🎈 5 &lt; 6 Our promises [https://example.com/parents]'.replace("🎈", String.fromCodePoint(127872)));
});
