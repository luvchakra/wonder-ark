import Image from "next/image";
import { BRAND_LOGO, type BrandAsset } from "../../brand/generated/assets";
import { DEFAULT_BRAND_NAME, brand, brandName, wordmarkParts } from "../../lib/brand";
import { cn } from "../../lib/utils";

/**
 * BRAND-04 (docs/plan/16-BRANDING-BACKLOG.md §7) -- the one way the platform renders its
 * logo. Every variant is the supplied logomark (brand/wonderark-mark.png) or a crop of the
 * approved brand board (brand/wonderark-brand-board.png), prepared by
 * scripts/build-brand-assets.mjs; nothing here or anywhere else draws a logo.
 *
 * - `primary` / `dark` -- the board's "Primary logo" and "Logo on dark" stacked lockups.
 * - `horizontal` -- the board's "Horizontal logo".
 * - `mark` / `mark-dark` -- the supplied W + wedge logomark, for light / navy grounds.
 * - `mono` / `gray` -- the board's dark and grey "Logo variations".
 *
 * BRAND-14: a logo or icon published on Platform admin → Branding takes the place of the
 * artwork. The built-in lockups have "WonderArk" drawn in them, so once the platform is
 * renamed and no logo is uploaded they give way to the new name set as text.
 *
 * `adaptive` renders a light-ground variant with its navy-ground twin swapped in by the
 * `dark:` variant -- pure CSS, so it works in Server Components and follows the
 * Appearance toggle. Leave it off on surfaces that are dark in both themes (the rail).
 */
export type WonderArkLogoVariant = "primary" | "dark" | "horizontal" | "mark" | "mark-dark" | "mono" | "gray";

export type WonderArkLogoSize = "xs" | "sm" | "md" | "lg" | "xl";

export const WONDERARK_LOGO_ASSETS: Record<WonderArkLogoVariant, BrandAsset> = {
  primary: BRAND_LOGO.primary,
  dark: BRAND_LOGO.primaryDark,
  horizontal: BRAND_LOGO.horizontal,
  mark: BRAND_LOGO.mark,
  "mark-dark": BRAND_LOGO.markOnDark,
  mono: BRAND_LOGO.mono,
  gray: BRAND_LOGO.gray,
};

const DARK_TWIN: Partial<Record<WonderArkLogoVariant, WonderArkLogoVariant>> = {
  primary: "dark",
  mark: "mark-dark",
};

type Family = "stacked" | "horizontal" | "mark";

const FAMILY: Record<WonderArkLogoVariant, Family> = {
  primary: "stacked",
  dark: "stacked",
  mono: "stacked",
  gray: "stacked",
  horizontal: "horizontal",
  mark: "mark",
  "mark-dark": "mark",
};

/**
 * Heights per size; widths follow the artwork. The smallest size of each family keeps
 * the spec's minimums (§27): the stacked lockup ~120px wide, the horizontal ~140px, the
 * mark ~20px.
 */
export const WONDERARK_LOGO_HEIGHT: Record<Family, Record<WonderArkLogoSize, string>> = {
  stacked: { xs: "h-20", sm: "h-24", md: "h-32", lg: "h-40", xl: "h-52" },
  horizontal: { xs: "h-6", sm: "h-8", md: "h-10", lg: "h-12", xl: "h-16" },
  mark: { xs: "h-3", sm: "h-4", md: "h-6", lg: "h-10", xl: "h-16" },
};

const isDarkGround = (variant: WonderArkLogoVariant) => variant === "dark" || variant === "mark-dark";

/** The published picture for a variant, or null to use the built-in artwork. */
function uploadedFor(variant: WonderArkLogoVariant): string | null {
  const { logoUrl, logoDarkUrl, iconUrl } = brand();
  if (FAMILY[variant] === "mark") return iconUrl;
  return (isDarkGround(variant) ? logoDarkUrl : null) ?? logoUrl;
}

/** Text sizes standing in for a lockup of each size. */
const WORDMARK_SIZE: Record<WonderArkLogoSize, string> = { xs: "text-lg", sm: "text-2xl", md: "text-2xl", lg: "text-3xl", xl: "text-4xl" };

/** The name in the brand's two colours, as the sidebar and emails write it. */
export function BrandWordmark({ name = brandName(), className }: { name?: string; className?: string }) {
  const [first, last] = wordmarkParts(name);
  return (
    <span className={className}>
      {first}
      {last ? <span className="text-brand-blue">{last}</span> : null}
    </span>
  );
}

export function WonderArkLogo({
  variant = "primary",
  size = "md",
  adaptive = false,
  decorative = false,
  alt = brandName(),
  priority = false,
  className,
}: {
  variant?: WonderArkLogoVariant;
  size?: WonderArkLogoSize;
  /** Swap in the navy-ground twin under the dark theme (light-ground variants only). */
  adaptive?: boolean;
  /** Next to a visible "WonderArk" label, or repeated: hidden from assistive tech (§30). */
  decorative?: boolean;
  alt?: string;
  priority?: boolean;
  className?: string;
}) {
  const sizing = cn(WONDERARK_LOGO_HEIGHT[FAMILY[variant]][size], "w-auto shrink-0 select-none", className);
  const a11y = decorative ? { alt: "", "aria-hidden": true as const } : { alt };
  const twin = adaptive ? DARK_TWIN[variant] : undefined;

  const uploaded = uploadedFor(variant);
  if (uploaded) {
    const picture = (src: string, shown: WonderArkLogoVariant, extra: string, a: { alt: string; "aria-hidden"?: true }) => (
      // An uploaded file's size and address aren't known at build time, so no next/image.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} {...a} draggable={false} className={cn(sizing, "max-w-full object-contain", extra)} data-logo-variant={shown} />
    );
    const twinSrc = twin ? uploadedFor(twin) : null;
    if (!twin || !twinSrc || twinSrc === uploaded) return picture(uploaded, variant, "", a11y);
    return (
      <>
        {picture(uploaded, variant, "dark:hidden", a11y)}
        {picture(twinSrc, twin, "hidden dark:block", { alt: "", "aria-hidden": true })}
      </>
    );
  }
  if (FAMILY[variant] !== "mark" && brandName() !== DEFAULT_BRAND_NAME) {
    return (
      <span {...(decorative ? { "aria-hidden": true } : {})} data-logo-variant={variant} className="inline-block max-w-full">
        <BrandWordmark
          className={cn("font-bold tracking-tight break-words", WORDMARK_SIZE[size], isDarkGround(variant) ? "text-white" : cn("text-brand-navy", adaptive && "dark:text-white"))}
        />
      </span>
    );
  }

  if (!twin) {
    return <Image {...WONDERARK_LOGO_ASSETS[variant]} {...a11y} priority={priority} draggable={false} className={sizing} data-logo-variant={variant} />;
  }
  return (
    <>
      <Image {...WONDERARK_LOGO_ASSETS[variant]} {...a11y} priority={priority} draggable={false} className={cn(sizing, "dark:hidden")} data-logo-variant={variant} />
      <Image
        {...WONDERARK_LOGO_ASSETS[twin]}
        alt=""
        aria-hidden
        priority={priority}
        draggable={false}
        className={cn(sizing, "hidden dark:block")}
        data-logo-variant={twin}
      />
    </>
  );
}
