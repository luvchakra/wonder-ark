import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ authorise: vi.fn(), update: vi.fn(), upload: vi.fn(), getWorkspace: vi.fn(), getProduct: vi.fn(), rows: [{ id: "p1" }] as { id: string }[] }));
vi.mock("server-only", () => ({}));
vi.mock("./campaigns", () => ({ authoriseCampaigns: h.authorise }));
vi.mock("../tenancy/queries", () => ({ getWorkspace: h.getWorkspace, getProduct: h.getProduct }));
vi.mock("@cofounderai/core/rbac/platform-admin", () => ({ requireSuperadmin: vi.fn() }));
vi.mock("../../db/server", () => ({
  createClient: async () => ({
    storage: { from: () => ({ upload: h.upload, getPublicUrl: (path: string) => ({ data: { publicUrl: `https://db.example/storage/v1/object/public/business-logos/${path}` } }) }) },
    from: () => ({ update: (patch: unknown) => (h.update(patch), { eq: () => ({ select: async () => ({ data: h.rows, error: null }) }) }) }),
  }),
}));
const { emailLook, lookImages, saveEmailLook } = await import("./look");

const png = (width = 200, height = 60) => {
  const bytes = Buffer.alloc(64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes);
  bytes.write("IHDR", 12, "latin1");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
};
const FOLDER = "https://db.example/storage/v1/object/public/business-logos";
const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.example");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async () => new Response(new Uint8Array(png())));
  h.authorise.mockResolvedValue("b1");
  h.getWorkspace.mockResolvedValue({ id: "w1", product_id: "p1" });
  h.getProduct.mockResolvedValue({ id: "p1", business_id: "b1" });
  h.upload.mockResolvedValue({ error: null });
  h.rows = [{ id: "p1" }];
});

describe("an offering's logo and colour in its emails (DISC-CAMP-P0-03.5)", () => {
  it("uses the offering's own logo, carried inside the message", async () => {
    const look = await emailLook({ email_logo_url: `${FOLDER}/b1/offering.png`, email_color: "#1d4ed8" }, { id: "b1", logo_url: `${FOLDER}/b1/business.png` });
    expect(look).toMatchObject({ color: "#1d4ed8", logo: { url: `${FOLDER}/b1/offering.png` } });
    expect(lookImages(look)).toMatchObject({ inlineImages: [{ cid: "offering-logo", contentType: "image/png" }] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to the business's logo", async () => {
    expect((await emailLook({}, { id: "b1", logo_url: `${FOLDER}/b1/business.png` })).logo?.url).toBe(`${FOLDER}/b1/business.png`);
  });

  it.each([
    ["another site", "https://evil.example/logo.png"],
    ["another business's folder", `${FOLDER}/b2/logo.png`],
    ["a path that climbs out", `${FOLDER}/b1/../b2/logo.png`],
    ["a coded path", `${FOLDER}/b1/%2e%2e%2fb2.png`],
  ])("never fetches %s", async (_label, url) => {
    expect(await emailLook({ email_logo_url: url }, { id: "b1" })).toEqual({ color: null, logo: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the name as text when the logo can't be read, is too big or is an SVG", async () => {
    const product = { email_logo_url: `${FOLDER}/b1/x.png` };
    fetchMock.mockRejectedValueOnce(new Error("down"));
    expect((await emailLook(product, { id: "b1" })).logo).toBeNull();
    fetchMock.mockResolvedValueOnce(new Response(new Uint8Array(Buffer.concat([png(), Buffer.alloc(300 * 1024)]))));
    expect((await emailLook(product, { id: "b1" })).logo).toBeNull();
    fetchMock.mockResolvedValueOnce(new Response("<svg onload='x'/>"));
    expect((await emailLook(product, { id: "b1" })).logo).toBeNull();
  });

  it("saves a logo under the business's own folder, with its colour", async () => {
    expect(await saveEmailLook("w1", { color: "#1D4ED8", logo: png(), removeLogo: false })).toEqual({ status: "saved" });
    expect(h.upload.mock.calls[0]![0]).toMatch(/^b1\/offering-p1-[0-9a-f]{16}\.png$/);
    expect(h.update).toHaveBeenCalledWith({ email_color: "#1d4ed8", email_logo_url: expect.stringContaining("/business-logos/b1/offering-p1-") });
  });

  it("removes a logo, and leaves it alone when only the colour changes", async () => {
    await saveEmailLook("w1", { color: "", logo: null, removeLogo: true });
    await saveEmailLook("w1", { color: "#000000", logo: null, removeLogo: false });
    expect(h.update.mock.calls.map(([patch]) => patch)).toEqual([{ email_color: null, email_logo_url: null }, { email_color: "#000000" }]);
  });

  it("refuses a file that isn't a picture, a colour that isn't one, and a person without permission", async () => {
    expect(await saveEmailLook("w1", { color: "", logo: Buffer.from("<svg/>"), removeLogo: false })).toMatchObject({ status: "refused" });
    expect(await saveEmailLook("w1", { color: "red", logo: null, removeLogo: false })).toMatchObject({ status: "refused" });
    h.authorise.mockRejectedValueOnce(new Error("Not allowed"));
    await expect(saveEmailLook("w1", { color: "", logo: png(), removeLogo: false })).rejects.toThrow("Not allowed");
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.update).not.toHaveBeenCalled();
  });

  it("doesn't say saved when no row was changed", async () => {
    h.rows = [];
    expect(await saveEmailLook("w1", { color: "", logo: null, removeLogo: false })).toMatchObject({ status: "refused" });
  });
});
