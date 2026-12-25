/** BRAND-14: reading the published brand never breaks a page. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const single = vi.fn();
vi.mock("next/cache", () => ({ unstable_cache: (read: () => unknown) => read }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ abortSignal: () => ({ single }) }) }) }) }),
}));
const { loadBrand } = await import("./load");
const { DEFAULT_BRAND, brand, setBrand } = await import("../lib/brand");

const row = { platform_name: "Northwind", tagline: null, meta_description: null, company_name: null, logo_url: null, logo_dark_url: null, favicon_url: null, primary_color: "#7c3aed", secondary_color: null, accent_color: null, email_from_name: null, support_email: null, support_url: null, footer_text: null };

beforeEach(() => {
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "k");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  single.mockReset().mockResolvedValue({ data: row, error: null });
});
afterEach(() => {
  setBrand(undefined);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("loadBrand", () => {
  it("fills what isn't set with the defaults", async () => {
    expect(await loadBrand()).toEqual({ ...DEFAULT_BRAND, name: "Northwind", primaryColor: "#7c3aed" });
    expect(brand().name).toBe("Northwind");
  });
  it("keeps the last known brand when it can't be read", async () => {
    await loadBrand();
    single.mockResolvedValue({ data: null, error: { message: "down" } });
    expect((await loadBrand()).name).toBe("Northwind");
    single.mockRejectedValue(new Error("network"));
    expect((await loadBrand()).name).toBe("Northwind");
  });
  it("reads nothing where the database isn't configured", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    expect(await loadBrand()).toEqual(DEFAULT_BRAND);
    expect(single).not.toHaveBeenCalled();
  });
});
