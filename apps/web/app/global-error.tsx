"use client";

import { brand, brandName } from "@cofounderai/core/lib/brand";
import { brandHex } from "@cofounderai/core/brand/hex";
import { RELOADING_TEXT, useReportCrash } from "@cofounderai/core/hooks/use-report-crash";
import { BRAND_ICON } from "@cofounderai/core/brand/generated/assets";

/**
 * The one boundary that catches an error thrown by the root layout itself (or
 * anything above every other error.tsx in the tree) -- Next.js requires this file to
 * render its own complete `<html>/<body>`, since triggering it means the real root
 * layout didn't render at all. Deliberately minimal and dependency-free (no
 * ThemeProvider, no shared UI components, inline styles only) -- if the root layout
 * itself is what failed, this boundary should not lean on anything that could fail the
 * same way. This is the platform's true last resort; every other route already has its
 * own error.tsx (dashboard, auth, onboarding, the public /p/** routes) that should
 * catch things first.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // Router context wraps this boundary, and the hook does nothing without it.
  const reloading = useReportCrash(error);
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", color: brandHex().dark }}>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: "1rem",
            minHeight: "100vh",
            padding: "1rem",
            textAlign: "center",
          }}
        >
          {/* Platform identity on the last-resort error page (§29). A plain <img> of the
              fixed-name icon: nothing here may depend on next/image or the stylesheet. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={brand().iconUrl ?? BRAND_ICON.favicon64} alt={`${brandName()}`} width={64} height={64} />
          {reloading ? null : <h1 style={{ fontSize: "1.125rem", fontWeight: 600, margin: 0 }}>Something went wrong</h1>}
          <p style={{ maxWidth: "28rem", fontSize: "0.875rem", color: brandHex().slate, margin: 0 }}>
            {reloading ? RELOADING_TEXT : "An unexpected error occurred. Please try again."}
          </p>
          {reloading ? null : (
          <button
            onClick={reset}
            style={{
              padding: "0.5rem 1rem",
              borderRadius: "0.375rem",
              border: "none",
              background: brandHex().blueAction,
              color: "white",
              fontSize: "0.875rem",
              cursor: "pointer",
            }}
          >
            Try again
          </button>
          )}
        </div>
      </body>
    </html>
  );
}
