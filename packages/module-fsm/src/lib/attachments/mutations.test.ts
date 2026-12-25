import { beforeEach, describe, expect, it, vi } from "vitest";

const uploadAttachment = vi.hoisted(() => vi.fn());
vi.mock("@cofounderai/core/licensing/queries", () => ({ requireModule: vi.fn() }));
vi.mock("@cofounderai/core/attachments/mutations", () => ({ uploadAttachment, deleteAttachment: vi.fn() }));

import { uploadJobAttachment } from "./mutations";

describe("uploadJobAttachment (ARK-09)", () => {
  beforeEach(() => uploadAttachment.mockReset());

  it("stores an allowed file under the type its extension names", async () => {
    await uploadJobAttachment("b", "j", new File(["x"], "site.heic", { type: "" }));
    const input = uploadAttachment.mock.calls[0]![0];
    expect(input).toMatchObject({ businessId: "b", entityType: "job", entityId: "j", fileName: "site.heic" });
    expect(input.file.type).toBe("image/heic");
    expect(input.file.size).toBe(1);
  });

  it("stores nothing when the file is refused", async () => {
    await expect(uploadJobAttachment("b", "j", new File(["x"], "page.html", { type: "text/html" }))).rejects.toThrow("Upload a photo, video or PDF.");
    const big = new File([new Uint8Array(4 * 1024 * 1024 + 1)], "big.pdf", { type: "application/pdf" });
    await expect(uploadJobAttachment("b", "j", big)).rejects.toThrow("4 MB");
    expect(uploadAttachment).not.toHaveBeenCalled();
  });
});
