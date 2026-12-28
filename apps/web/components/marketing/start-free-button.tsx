import { LandingButton, landingButtonVariants } from "./landing-button";

/** The public site's way into sign-up. PLATFORM-P1-21.1: greyed out, saying "Coming soon",
 * until a superadmin opens sign-in. */
export function StartFreeButton({ open, size, className }: { open: boolean; size?: "default" | "lg"; className?: string }) {
  if (open) {
    return (
      <LandingButton href="/signup" size={size} className={className}>
        Start Free
      </LandingButton>
    );
  }
  return (
    <button type="button" disabled className={landingButtonVariants({ size, className })}>
      Coming soon
    </button>
  );
}
