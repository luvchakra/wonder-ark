/**
 * ARK-09 -- what a Service job file and a Finance evidence file may be. Kept free of
 * server imports so the upload forms check a file before sending it (a server action
 * refuses an oversized request with no useful message) and the server checks it again.
 */

/** Files travel through a server action, and Vercel refuses request bodies over 4.5 MB. */
export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;

/** The types each extension may claim. The first is the one stored, and the attachments
 * bucket must allow it (20261225060000_block_unsafe_uploads_and_blank_names.sql). */
const MIME_BY_EXTENSION = {
  png: ["image/png"],
  jpg: ["image/jpeg"],
  jpeg: ["image/jpeg"],
  webp: ["image/webp"],
  gif: ["image/gif"],
  heic: ["image/heic", "image/heif"],
  heif: ["image/heif", "image/heic"],
  mp4: ["video/mp4"],
  mov: ["video/quicktime"],
  webm: ["video/webm"],
  pdf: ["application/pdf"],
  docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  // Windows reports a CSV as an Excel file when Excel is installed.
  csv: ["text/csv", "application/vnd.ms-excel"],
} as const satisfies Record<string, readonly string[]>;

/** The reason a form can't be sent, or null. For the browser: a request over the server
 * action limit is refused before the action runs, which replaces the page with an error. */
export function oversizedFileReason(data: FormData): string | null {
  const files = [...data.values()].filter((value): value is File => value instanceof File);
  return files.reduce((total, file) => total + file.size, 0) > MAX_ATTACHMENT_BYTES
    ? `Files must be ${MAX_ATTACHMENT_BYTES / (1024 * 1024)} MB or smaller.`
    : null;
}

type Extension = keyof typeof MIME_BY_EXTENSION;

export type AttachmentRule = { extensions: readonly Extension[]; describe: string };

const PHOTOS = ["png", "jpg", "jpeg", "webp", "gif", "heic", "heif"] as const;

export const JOB_FILE_RULE: AttachmentRule = {
  extensions: [...PHOTOS, "mp4", "mov", "webm", "pdf"],
  describe: "a photo, video or PDF",
};

export const EVIDENCE_FILE_RULE: AttachmentRule = {
  extensions: ["pdf", ...PHOTOS, "docx", "xlsx", "csv"],
  describe: "a PDF, image, Word, Excel or CSV file",
};

/** For a file input's `accept`. */
export function acceptFor(rule: AttachmentRule): string {
  return rule.extensions.map((extension) => `.${extension}`).join(",");
}

/**
 * Checks size, extension and claimed type, and gives the content type to store. A browser
 * that doesn't know a type (HEIC on Windows) sends none, which is accepted: the extension
 * decides. A type that contradicts the extension is refused.
 */
export function checkAttachmentFile(
  file: { name: string; type: string; size: number },
  rule: AttachmentRule,
): { ok: true; contentType: string } | { ok: false; reason: string } {
  if (file.size <= 0) return { ok: false, reason: "That file is empty." };
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return { ok: false, reason: `Files must be ${MAX_ATTACHMENT_BYTES / (1024 * 1024)} MB or smaller.` };
  }
  const dot = file.name.lastIndexOf(".");
  const extension = rule.extensions.find((allowed) => allowed === file.name.slice(dot + 1).toLowerCase());
  if (dot < 0 || !extension) return { ok: false, reason: `Upload ${rule.describe}.` };
  const mimes: readonly string[] = MIME_BY_EXTENSION[extension];
  const claimed = file.type.split(";")[0]!.trim().toLowerCase();
  if (claimed && !mimes.includes(claimed)) return { ok: false, reason: "The file's type does not match its extension." };
  return { ok: true, contentType: mimes[0]! };
}
