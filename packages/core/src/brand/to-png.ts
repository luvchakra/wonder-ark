/** Browser only: redraws a picked picture as a PNG, so any type the browser can show works
 * (SVG and WebP included) and what is stored is always one safe type. */
export type PngResult = { blob: Blob; canvas: HTMLCanvasElement };

/** `square` centres it on a transparent square of that size; `box` only ever makes it smaller. */
export async function toPng(file: File, size: { square: number } | { box: { width: number; height: number } }): Promise<PngResult> {
  const address = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    const { naturalWidth: w, naturalHeight: h } = image;
    if (!w || !h) throw new Error("no size");
    const scale = "square" in size ? size.square / Math.max(w, h) : Math.min(1, size.box.width / w, size.box.height / h);
    const [dw, dh] = [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
    const canvas = document.createElement("canvas");
    canvas.width = "square" in size ? size.square : dw;
    canvas.height = "square" in size ? size.square : dh;
    canvas.getContext("2d")!.drawImage(image, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((made) => (made ? resolve(made) : reject(new Error("no picture"))), "image/png"));
    return { blob, canvas };
  } finally {
    URL.revokeObjectURL(address);
  }
}

/** The strongest colour in a picture's pixels (RGBA), or null when it is black, white or grey. */
export function mainColor(pixels: ArrayLike<number>): string | null {
  const buckets = new Map<string, { weight: number; r: number; g: number; b: number; n: number }>();
  for (let at = 0; at + 3 < pixels.length; at += 4) {
    const [r, g, b, a] = [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!, pixels[at + 3]!];
    const strength = Math.max(r, g, b) - Math.min(r, g, b);
    if (a < 200 || strength < 40) continue;
    const key = `${r >> 5}-${g >> 5}-${b >> 5}`;
    const bucket = buckets.get(key) ?? { weight: 0, r: 0, g: 0, b: 0, n: 0 };
    buckets.set(key, { weight: bucket.weight + strength, r: bucket.r + r, g: bucket.g + g, b: bucket.b + b, n: bucket.n + 1 });
  }
  const best = [...buckets.values()].sort((x, y) => y.weight - x.weight)[0];
  return best ? `#${[best.r, best.g, best.b].map((sum) => Math.round(sum / best.n).toString(16).padStart(2, "0")).join("")}` : null;
}
