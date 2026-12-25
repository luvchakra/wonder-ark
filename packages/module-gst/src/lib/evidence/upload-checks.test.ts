import { beforeEach, describe, expect, it, vi } from "vitest";

const uploadAttachment = vi.hoisted(() => vi.fn());
vi.mock("@cofounderai/core/licensing/queries", () => ({ requireModule: vi.fn() }));
vi.mock("@cofounderai/core/rbac/require-permission", () => ({ requirePermission: vi.fn() }));
vi.mock("@cofounderai/core/attachments/mutations", () => ({ uploadAttachment }));
vi.mock("./queries", () => ({ getComplianceEvidenceById: async () => ({ id: "e" }) }));
vi.mock("../../db/server", () => {
  const c: Record<string, unknown> = {};
  for (const m of ["from", "insert", "select"]) c[m] = () => c;
  c.single = async () => ({ data: { id: "e" }, error: null });
  return { createClient: async () => c };
});

import { recordComplianceEvidence } from "./mutations";

describe("recordComplianceEvidence file checks (ARK-09)", () => {
  beforeEach(() => uploadAttachment.mockReset().mockResolvedValue({ id: "a" }));

  it("stores an allowed file", async () => {
    await recordComplianceEvidence("b", { file: new Blob(["x"], { type: "application/pdf" }), fileName: "arn.pdf", evidenceType: "other" });
    expect(uploadAttachment.mock.calls[0]![0].file.type).toBe("application/pdf");
  });

  it.each([
    ["notice.html", "text/html", 1, "Upload a PDF"],
    ["notice.pdf", "text/html", 1, "does not match"],
    ["notice.pdf", "application/pdf", 4 * 1024 * 1024 + 1, "4 MB"],
  ])("stores nothing for %s (%s, %i bytes)", async (fileName, type, size, reason) => {
    const file = new Blob([new Uint8Array(size)], { type });
    await expect(recordComplianceEvidence("b", { file, fileName, evidenceType: "other" })).rejects.toThrow(reason);
    expect(uploadAttachment).not.toHaveBeenCalled();
  });
});
