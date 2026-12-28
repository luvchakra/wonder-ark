"use client";

import { useRef, useState } from "react";
import { toPng } from "@cofounderai/core/brand/to-png";
import { Button } from "@cofounderai/core/ui/button";
import { Label } from "@cofounderai/core/ui/label";
import { uploadBrandImageAction } from "./actions";

/** The largest a logo is ever shown, doubled for sharp screens. */
const LOGO_BOX = { width: 1200, height: 320 };
const ICON_SIZE = 512;

/** BRAND-14: one uploaded picture. The hidden input carries its address into the draft. */
export function ImageField({
  name,
  kind,
  label,
  hint,
  defaultUrl,
  error,
  dark = false,
}: {
  name: string;
  kind: "logo" | "logo-dark" | "icon";
  label: string;
  hint: string;
  defaultUrl: string;
  error?: string;
  /** Shown on a dark ground, as it will be used. */
  dark?: boolean;
}) {
  const [url, setUrl] = useState(defaultUrl);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setProblem(null);
    try {
      const data = new FormData();
      data.set("kind", kind);
      data.set("file", (await toPng(file, kind === "icon" ? { square: ICON_SIZE } : { box: LOGO_BOX })).blob, `${kind}.png`);
      const result = await uploadBrandImageAction(data);
      if (result.ok) setUrl(result.url);
      else setProblem(result.error);
    } catch {
      setProblem("That file couldn't be read as a picture.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  const message = problem ?? error;
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`${name}-file`} className="text-zinc-300">
        {label}
      </Label>
      <input type="hidden" name={name} value={url} />
      <div className={`flex h-20 items-center justify-center rounded-md border border-zinc-700 p-3 ${dark ? "bg-zinc-950" : "bg-white"}`}>
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element -- an uploaded picture, known only at run time
          <img src={url} alt={`${label} preview`} className="max-h-full max-w-full object-contain" />
        ) : (
          <span className={`text-xs ${dark ? "text-zinc-400" : "text-zinc-600"}`}>Built-in</span>
        )}
      </div>
      <input
        ref={input}
        id={`${name}-file`}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => void pick(event.target.files?.[0])}
      />
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => input.current?.click()}
          className="border-zinc-700 bg-zinc-900 text-zinc-100 hover:bg-zinc-800 hover:text-zinc-50"
        >
          {busy ? "Uploading…" : url ? "Replace" : "Upload"}
        </Button>
        {url ? (
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setUrl("")} className="text-zinc-300 hover:bg-zinc-800 hover:text-zinc-50">
            Remove
          </Button>
        ) : null}
      </div>
      {message ? (
        <p role="alert" className="text-xs text-red-400">
          {message}
        </p>
      ) : (
        <p className="text-xs text-zinc-400">{hint}</p>
      )}
    </div>
  );
}
