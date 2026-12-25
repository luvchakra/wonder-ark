/** BRAND-14: what an uploaded logo or icon must be, and who may upload one. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ requireSuperadmin: vi.fn(), upload: vi.fn(), from: vi.fn() }));
vi.mock("../rbac/platform-admin", () => ({ requireSuperadmin: h.requireSuperadmin }));
vi.mock("../db/admin", () => ({ createAdminClient: () => ({ storage: { from: h.from } }) }));
const { brandImageProblem, uploadBrandImage } = await import("./brand-image");

function png(width: number, height: number, size = 100): Buffer {
  const bytes = Buffer.alloc(size);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes);
  bytes.write("IHDR", 12, "latin1");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

beforeEach(() => {
  vi.resetAllMocks();
  h.upload.mockResolvedValue({ error: null });
  h.from.mockReturnValue({ upload: h.upload, getPublicUrl: (path: string) => ({ data: { publicUrl: `https://x/${path}` } }) });
});

describe("brandImageProblem", () => {
  it("takes a PNG logo of any sensible size and an icon of exactly 512", () => {
    expect(brandImageProblem("logo", png(1200, 300))).toBeNull();
    expect(brandImageProblem("icon", png(512, 512))).toBeNull();
    expect(brandImageProblem("icon", png(512, 300))).toMatch(/wrong size/);
    expect(brandImageProblem("logo", png(9000, 300))).toMatch(/wrong size/);
  });
  it("refuses other files, whatever they are called, and big ones", () => {
    expect(brandImageProblem("logo", Buffer.from("<svg onload=alert(1)>".padEnd(60)))).toMatch(/couldn't be read/);
    expect(brandImageProblem("logo", Buffer.alloc(0))).toMatch(/couldn't be read/);
    expect(brandImageProblem("logo", png(10, 10, 1024 * 1024 + 1))).toMatch(/1 MB/);
  });
});

describe("uploadBrandImage", () => {
  it("checks the person before anything else", async () => {
    h.requireSuperadmin.mockRejectedValue(new Error("Forbidden"));
    await expect(uploadBrandImage("logo", png(10, 10))).rejects.toThrow("Forbidden");
    expect(h.from).not.toHaveBeenCalled();
  });
  it("names the file by its content, and never reports a failed save as saved", async () => {
    const first = await uploadBrandImage("logo", png(10, 10));
    expect(first).toEqual({ ok: true, url: expect.stringMatching(/^https:\/\/x\/logo-[0-9a-f]{16}\.png$/) });
    expect(await uploadBrandImage("logo", png(10, 10))).toEqual(first);
    h.upload.mockResolvedValue({ error: { message: "secret detail" } });
    expect(await uploadBrandImage("logo", png(10, 10))).toEqual({ ok: false, error: expect.not.stringContaining("secret") });
  });
});
