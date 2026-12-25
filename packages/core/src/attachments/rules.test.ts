import { describe, expect, it } from "vitest";
import { checkAttachmentFile, EVIDENCE_FILE_RULE, JOB_FILE_RULE, MAX_ATTACHMENT_BYTES, oversizedFileReason } from "./rules";

const file = (name: string, type: string, size = 100) => ({ name, type, size });

describe("checkAttachmentFile (ARK-09)", () => {
  it.each([
    ["photo.JPG", "image/jpeg"],
    ["IMG_1.heic", "image/heic"],
    ["clip.mov", "video/quicktime"],
    ["report.final.pdf", "application/pdf"],
  ])("accepts %s on a job", (name, type) => {
    expect(checkAttachmentFile(file(name, type), JOB_FILE_RULE)).toEqual({ ok: true, contentType: type });
  });

  it.each([
    ["page.html", "text/html"],
    ["drawing.svg", "image/svg+xml"],
    ["setup.exe", "application/octet-stream"],
    ["photo.jpg.exe", "image/jpeg"],
    ["pdf", "application/pdf"],
    ["constructor.constructor", ""],
  ])("refuses %s for both", (name, type) => {
    expect(checkAttachmentFile(file(name, type), JOB_FILE_RULE).ok).toBe(false);
    expect(checkAttachmentFile(file(name, type), EVIDENCE_FILE_RULE).ok).toBe(false);
  });

  it("refuses a type that contradicts the extension", () => {
    expect(checkAttachmentFile(file("a.pdf", "text/html"), EVIDENCE_FILE_RULE)).toEqual({
      ok: false,
      reason: "The file's type does not match its extension.",
    });
  });

  it("goes by the extension when the browser sends no type", () => {
    expect(checkAttachmentFile(file("a.heic", ""), JOB_FILE_RULE)).toEqual({ ok: true, contentType: "image/heic" });
  });

  it("stores a CSV as CSV when Windows calls it Excel, and keeps office files off jobs", () => {
    const csv = file("a.csv", "application/vnd.ms-excel");
    expect(checkAttachmentFile(csv, EVIDENCE_FILE_RULE)).toEqual({ ok: true, contentType: "text/csv" });
    expect(checkAttachmentFile(csv, JOB_FILE_RULE)).toEqual({ ok: false, reason: "Upload a photo, video or PDF." });
  });

  it("refuses an empty file and one over the limit, and accepts one at it", () => {
    expect(checkAttachmentFile(file("a.pdf", "application/pdf", 0), JOB_FILE_RULE).ok).toBe(false);
    expect(checkAttachmentFile(file("a.pdf", "application/pdf", MAX_ATTACHMENT_BYTES), JOB_FILE_RULE).ok).toBe(true);
    expect(checkAttachmentFile(file("a.pdf", "application/pdf", MAX_ATTACHMENT_BYTES + 1), JOB_FILE_RULE)).toEqual({
      ok: false,
      reason: "Files must be 4 MB or smaller.",
    });
  });
});

describe("oversizedFileReason", () => {
  const form = (...sizes: number[]) => {
    const data = new FormData();
    data.set("name", "Logo");
    sizes.forEach((size, i) => data.set(`file${i}`, new File([new Uint8Array(size)], "a.png")));
    return data;
  };
  it("stops a form whose files the server would refuse to receive", () => {
    expect(oversizedFileReason(form(MAX_ATTACHMENT_BYTES + 1))).toBe("Files must be 4 MB or smaller.");
    expect(oversizedFileReason(form(MAX_ATTACHMENT_BYTES, 1))).toBe("Files must be 4 MB or smaller.");
  });
  it("lets through no file, an empty file field and a file at the limit", () => {
    for (const data of [form(), form(0), form(MAX_ATTACHMENT_BYTES)]) expect(oversizedFileReason(data)).toBeNull();
  });
});
