"use client";

import type { ChangeEvent, ComponentProps } from "react";
import { MAX_ATTACHMENT_BYTES } from "../../attachments/rules";

/** What the browser says when the chosen files are too big to send; "" when they're fine. */
export function fileSizeMessage(files: ArrayLike<{ size: number }> | null): string {
  const total = Array.from(files ?? []).reduce((sum, file) => sum + file.size, 0);
  if (total <= MAX_ATTACHMENT_BYTES) return "";
  const limit = `${MAX_ATTACHMENT_BYTES / (1024 * 1024)} MB`;
  return files!.length > 1 ? `These files add up to more than ${limit}. Upload fewer at a time.` : `Files must be ${limit} or smaller.`;
}

/**
 * ARK-09: a file input for a form that posts to a server action. A request over the hosting
 * limit is refused before the action runs, which replaces the page with an error, so the
 * browser stops the form here instead and says why next to the field.
 */
export function FileInput({ onChange, ...props }: Omit<ComponentProps<"input">, "type">) {
  return (
    <input
      type="file"
      {...props}
      onChange={(event: ChangeEvent<HTMLInputElement>) => {
        const message = fileSizeMessage(event.target.files);
        event.target.setCustomValidity(message);
        if (message) event.target.reportValidity();
        onChange?.(event);
      }}
    />
  );
}
