/** BRAND-14: the uploaded logo in platform emails, inside the message and never fetched by the reader. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BRAND, setBrand } from "../lib/brand";
import { withLogo } from "./logo";
import { renderEmailHtml } from "./render";

const STORAGE = "https://ref.supabase.co/storage/v1/object/public/platform-brand";
const mail = (platform: boolean) => ({ html: renderEmailHtml({ brandName: "Northwind", body: "Hi", websiteUrl: null, replyToEmail: "a@example.org", platform }) });
const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://ref.supabase.co");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset().mockImplementation(async () => new Response(Buffer.from("png-bytes")));
});
afterEach(() => {
  setBrand(undefined);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const publish = (logoUrl: string | null) => setBrand({ ...DEFAULT_BRAND, name: "Northwind", logoUrl });

describe("withLogo", () => {
  it("swaps the name for the logo and attaches the picture", async () => {
    publish(`${STORAGE}/logo-1.png`);
    const sent = await withLogo(mail(true));
    expect(sent.html).toContain('<img src="cid:brand-logo" alt="Northwind"');
    expect(sent.html).not.toMatch(/src="http/);
    expect(sent.inlineImages).toEqual([{ cid: "brand-logo", filename: "logo.png", contentType: "image/png", content: Buffer.from("png-bytes") }]);
  });

  it("never touches a business's own mail to its customers", async () => {
    publish(`${STORAGE}/logo-2.png`);
    expect(await withLogo(mail(false))).toEqual(mail(false));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps the name as text when there is no logo, or it can't be read", async () => {
    publish(null);
    expect(await withLogo(mail(true))).toEqual(mail(true));
    publish(`${STORAGE}/logo-3.png`);
    fetchMock.mockRejectedValueOnce(new Error("down"));
    expect(await withLogo(mail(true))).toEqual(mail(true));
    fetchMock.mockResolvedValueOnce(new Response("", { status: 404 }));
    expect(await withLogo(mail(true))).toEqual(mail(true));
  });

  it("fetches nothing but our own storage", async () => {
    publish("https://evil.example/logo.png");
    expect(await withLogo(mail(true))).toEqual(mail(true));
    publish("https://ref.supabase.co.evil.example/storage/v1/object/public/platform-brand/a.png");
    await withLogo(mail(true));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
