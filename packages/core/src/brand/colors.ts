/**
 * BRAND-14: colour arithmetic for the published brand colours. Three are chosen; every
 * shade the design needs (hover, tints, the dark theme's lifted versions) is worked out
 * here so that text stays readable whatever was picked.
 */
import { DEFAULT_BRAND, type Brand } from "../lib/brand";

type Rgb = [number, number, number];

const parse = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb;
const format = (rgb: Rgb) => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

/** `amount` of `other` mixed into `hex` (0 to 1). */
export function mix(hex: string, other: string, amount: number): string {
  const [a, b] = [parse(hex), parse(other)];
  return format(a.map((c, i) => c + (b[i]! - c) * amount) as Rgb);
}

function luminance(hex: string): number {
  const [r, g, b] = parse(hex).map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** `hex` moved toward `toward` in small steps until it reads on `ground`. */
function until(hex: string, toward: string, ground: string, ratio: number): string {
  for (let amount = 0; amount < 1; amount += 0.05) {
    const candidate = mix(hex, toward, amount);
    if (contrast(candidate, ground) >= ratio) return candidate;
  }
  return toward;
}

/** Normal text needs 4.5:1; the menu also carries quieter text, so its ground needs more. */
export const MIN_PRIMARY_CONTRAST = 4.5;
export const MIN_SECONDARY_CONTRAST = 7;

const WHITE = "#ffffff";
const BLACK = "#000000";
/** The dark theme's card (ui-theme.css), the lightest ground its text sits on. */
const DARK_CARD = "#151d2e";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * The CSS that puts the published colours over ui-theme.css, or "" when they are the
 * built-in ones. Doubled selectors outrank the stylesheet whichever loads first.
 */
export function brandCss({ primaryColor, secondaryColor, accentColor }: Brand): string {
  const light: string[] = [];
  const dark: string[] = [];
  const landing: string[] = [];

  if (!same(primaryColor, DEFAULT_BRAND.primaryColor)) {
    const strong = mix(primaryColor, BLACK, 0.1);
    light.push(
      `--brand-blue-action:${primaryColor}`,
      `--brand-blue-action-hover:${mix(primaryColor, BLACK, 0.15)}`,
      `--accent:${mix(WHITE, primaryColor, 0.12)}`,
      `--accent-foreground:${strong}`,
      `--primary-subtle:${strong}`,
    );
    const lifted = until(primaryColor, WHITE, DARK_CARD, 5.5);
    const pale = until(primaryColor, WHITE, DARK_CARD, 8.5);
    dark.push(
      `--primary:${lifted}`,
      `--primary-hover:${mix(lifted, WHITE, 0.2)}`,
      `--accent:${mix(DARK_CARD, primaryColor, 0.25)}`,
      `--accent-foreground:${pale}`,
      `--primary-subtle:${pale}`,
    );
  }
  if (!same(secondaryColor, DEFAULT_BRAND.secondaryColor)) {
    // The rail is the same in both themes, so its quieter text is set for both.
    const quiet = `--sidebar-muted:${until("#94a3b8", WHITE, secondaryColor, 4.5)}`;
    light.push(`--brand-navy:${secondaryColor}`, quiet);
    dark.push(quiet);
  }
  if (!same(accentColor, DEFAULT_BRAND.accentColor)) {
    const lifted = until(accentColor, WHITE, DARK_CARD, 5.5);
    light.push(
      `--brand-blue:${accentColor}`,
      `--brand-cyan:${mix(accentColor, WHITE, 0.3)}`,
      `--brand-light-blue:${mix(accentColor, WHITE, 0.5)}`,
      `--brand-gradient:linear-gradient(135deg,${mix(accentColor, BLACK, 0.1)} 0%,${accentColor} 45%,${mix(accentColor, WHITE, 0.3)} 100%)`,
      `--ring:${accentColor}73`,
      `--sidebar-ring:${accentColor}8c`,
    );
    dark.push(`--ring:${lifted}8c`, `--chart-1:${lifted}`);
    landing.push(`--ring:${accentColor}80`, `--landing-accent-glow:${accentColor}29`);
  }

  const rule = (selector: string, lines: string[]) => (lines.length ? `${selector}{${lines.join(";")}}` : "");
  return (
    rule(":root:root", light) +
    rule(':root:root.dark,:root:root:has([data-theme-lock="dark"])', dark) +
    rule(".landing-theme.landing-theme", landing)
  );
}
