import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { badgeVariants } from "./badge";
import { buttonVariants } from "./button-variants";

/**
 * PLATFORM-P0-19.1: every badge and button variant stays readable (WCAG AA, 4.5:1) in
 * the light and dark themes. Colours are read from the variants' own classes and from
 * ui-theme.css, so changing either one is checked here.
 */
const root = resolve(__dirname, "../../../../..");
const css = readFileSync(resolve(root, "packages/core/src/ui-theme.css"), "utf8");

type Rgb = [number, number, number];
type Tokens = Record<string, string>;

function tokens(selector: string): Tokens {
  const start = css.indexOf(`\n${selector}`);
  if (start < 0) throw new Error(`No ${selector} block in ui-theme.css`);
  const body = css.slice(start, css.indexOf("\n}", start));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]));
}

const light = tokens(":root {");
const dark = { ...light, ...tokens('.dark,\n:root:has([data-theme-lock="dark"]) {') };

/** Linear-light sRGB, clamped to gamut. */
function oklch(l: number, c: number, h: number): Rgb {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
    -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
    -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
  ].map((v) => Math.min(1, Math.max(0, v))) as Rgb;
}

function color(theme: Tokens, name: string): Rgb {
  const value = theme[name];
  const ref = value?.match(/^var\(--([\w-]+)\)$/);
  if (ref?.[1]) return color(theme, ref[1]);
  const m = value?.match(/^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/);
  if (!m) throw new Error(`--${name} is not an opaque oklch colour: ${value}`);
  return oklch(Number(m[1]), Number(m[2]), Number(m[3]));
}

const encode = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const decode = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** Browsers blend a translucent fill in gamma-encoded sRGB. */
const over = (fill: Rgb, ground: Rgb, alpha: number) =>
  fill.map((v, i) => decode(encode(v) * alpha + encode(ground[i] ?? 0) * (1 - alpha))) as Rgb;

function contrast(a: Rgb, b: Rgb): number {
  const lum = ([r, g, bl]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  return (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
}

/** The last `bg-*` / `text-*` colour class with the given prefix ("" or "hover:"). */
function pick(classes: string, theme: Tokens, prefix: string, kind: "bg" | "text") {
  const pattern = new RegExp(`^${prefix}${kind}-([a-z-]+?)(?:/(\\d+))?$`);
  let found: { name: string; alpha: number } | null = null;
  for (const cls of classes.split(/\s+/)) {
    const [, name, alpha] = cls.match(pattern) ?? [];
    if (name && name in theme) found = { name, alpha: Number(alpha ?? 100) / 100 };
  }
  return found;
}

const badges = ["default", "secondary", "destructive", "success", "warning", "solid", "outline"] as const;
const buttons = ["default", "destructive", "outline", "secondary", "ghost", "link"] as const;
const variants: [string, string][] = [
  ...badges.map((v): [string, string] => [`badge ${v}`, badgeVariants({ variant: v })]),
  ...buttons.map((v): [string, string] => [`button ${v}`, buttonVariants({ variant: v })]),
];

// Tailwind zinc-900 and zinc-950: the platform admin portal's own surfaces.
const portal: [string, Rgb][] = [
  ["zinc-900", oklch(0.21, 0.006, 285.885)],
  ["zinc-950", oklch(0.141, 0.005, 285.823)],
];
const themes: [string, Tokens, [string, Rgb][]][] = [
  ["light", light, []],
  ["dark", dark, portal],
];

describe.each(themes)("%s theme contrast", (_name, theme, extra) => {
  const grounds: [string, Rgb][] = [
    ["background", color(theme, "background")],
    ["card", color(theme, "card")],
    ...extra,
  ];

  it.each(variants)("%s is readable, at rest and hovered", (_variant, classes) => {
    const rest = { bg: pick(classes, theme, "", "bg"), text: pick(classes, theme, "", "text") };
    const hover = {
      bg: pick(classes, theme, "hover:", "bg") ?? rest.bg,
      text: pick(classes, theme, "hover:", "text") ?? rest.text,
    };
    for (const [ground, groundColor] of grounds) {
      for (const [state, { bg, text }] of Object.entries({ rest, hover })) {
        const fill = bg ? over(color(theme, bg.name), groundColor, bg.alpha) : groundColor;
        // Variants with no text class of their own inherit the page's.
        const ratio = contrast(color(theme, text?.name ?? "foreground"), fill);
        expect(ratio, `${state} on ${ground}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe("platform admin portal", () => {
  it("locks the tokens to dark, because its pages are dark in both themes", () => {
    const shell = readFileSync(resolve(root, "apps/web/app/platform/platform-shell.tsx"), "utf8");
    expect(shell).toContain('<div data-theme-lock="dark"');
  });

  it("keeps the light zinc text its badges and buttons use readable on their fill", () => {
    // zinc-400 is the dimmest text the portal puts on an outline badge or button.
    expect(contrast(oklch(0.705, 0.015, 286.067), color(dark, "card"))).toBeGreaterThanOrEqual(4.5);
  });
});
