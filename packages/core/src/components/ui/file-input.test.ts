import { describe, expect, it } from "vitest";
import { MAX_ATTACHMENT_BYTES } from "../../attachments/rules";
import { fileSizeMessage } from "./file-input";

describe("fileSizeMessage (ARK-09)", () => {
  it("accepts nothing chosen and files that fit together", () => {
    expect(fileSizeMessage(null)).toBe("");
    expect(fileSizeMessage([{ size: MAX_ATTACHMENT_BYTES - 1 }, { size: 1 }])).toBe("");
  });
  it("stops one file, or several together, that the server would refuse", () => {
    expect(fileSizeMessage([{ size: MAX_ATTACHMENT_BYTES + 1 }])).toBe("Files must be 4 MB or smaller.");
    expect(fileSizeMessage([{ size: MAX_ATTACHMENT_BYTES }, { size: 1 }])).toContain("Upload fewer at a time");
  });
});
