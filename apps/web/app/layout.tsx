import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Suspense } from "react";
import { Inter, Geist_Mono } from "next/font/google";
import { SITE_URL } from "@cofounderai/core/site";
import { isTestSite } from "@cofounderai/core/lib/test-site";
import { brand, brandName, brandScript } from "@cofounderai/core/lib/brand";
import { brandCss } from "@cofounderai/core/brand/colors";
import { loadBrand } from "@cofounderai/core/brand/load";
import {
  brandDescription,
  brandMetadataIcons,
  brandThemeColor,
  brandTitle,
  brandTitleTemplate,
  usesBuiltInIdentity,
} from "@cofounderai/core/brand/identity";
import { BRAND_ICON } from "@cofounderai/core/brand/generated/assets";
import { EarlyMenuTapScript } from "@cofounderai/core/shell/early-menu-tap-script";
import { ThemeProvider } from "@cofounderai/core/theme/theme-provider";
import { ThemeScript } from "@cofounderai/core/theme/theme-script";
import { TopProgressBar } from "@cofounderai/core/navigation/top-progress-bar";
import { Toaster } from "@cofounderai/core/ui/sonner";
import { InstallBanner } from "@/components/install-banner/install-banner";
import { MemberSource } from "@/components/member-source/member-source";
import { InstallPromptCaptureScript } from "@/components/install-banner/install-prompt-capture-script";
import "./globals.css";

// Inter, the WonderArk brand typeface (docs/plan/16-BRANDING-BACKLOG.md §4): a single
// sans family throughout, per docs/DESIGN.md. Mono stays Geist Mono for code and IDs.
const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

// BRAND-07: "WonderArk — Business in One Place", "{Page} | WonderArk". BRAND-14: all of it from
// the published branding, link-preview picture included.
export async function generateMetadata(): Promise<Metadata> {
  await loadBrand();
  const title = brandTitle();
  const description = brandDescription();
  const images = [usesBuiltInIdentity() ? BRAND_ICON.shareImage : "/api/brand/share-image"];
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: title, template: brandTitleTemplate() },
    description,
    applicationName: brandName(),
    icons: brandMetadataIcons(),
    openGraph: { type: "website", siteName: brandName(), title, description, images },
    twitter: { card: "summary", title, description, images },
    // BRAND-13: Add to Home Screen on iOS/iPadOS -- the home-screen name, a light status bar
    // over the app, and the legacy capable flag (Next emits only `mobile-web-app-capable`).
    appleWebApp: { capable: true, title: brandName(), statusBarStyle: "default" },
    other: { "apple-mobile-web-app-capable": "yes" },
  };
}

export async function generateViewport(): Promise<Viewport> {
  await loadBrand();
  return { themeColor: brandThemeColor() };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  await loadBrand();
  const css = brandCss(brand());
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        {/* BRAND-14: the published brand, for client components, before any of them loads. */}
        <script dangerouslySetInnerHTML={{ __html: brandScript(brand()) }} />
        {css ? <style dangerouslySetInnerHTML={{ __html: css }} /> : null}
        <ThemeScript />
        <InstallPromptCaptureScript />
        <EarlyMenuTapScript />
      </head>
      <body className="min-h-full flex flex-col">
        <Suspense fallback={null}>
          <TopProgressBar />
        </Suspense>
        {/* ARK-01: so nobody takes the test site for the live one. */}
        {isTestSite() ? (
          <p role="note" className="bg-foreground px-4 py-1.5 text-center text-xs font-medium text-background">
            Test site. Emails and messages are not sent.
          </p>
        ) : null}
        <MemberSource mainHost={new URL(SITE_URL).hostname} />
        <ThemeProvider>
          {/* BRAND-13: first in the body, so it sits above every header and pushes it down. */}
          <InstallBanner />
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
