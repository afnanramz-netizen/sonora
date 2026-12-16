import type { Metadata, Viewport } from "next";
import { Instrument_Serif, Manrope } from "next/font/google";
import type { ReactNode } from "react";

import { AppProviders } from "@/components/providers/app-providers";
import { isIndexingAllowed } from "@/config/indexing";
import { getAppUrl, siteConfig } from "@/config/site";
import { THEME_COLORS, themeInitScript } from "@/lib/theme/theme";

import "./globals.css";

/** Body text and interface controls. */
const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin"],
  display: "swap",
});

/** Large editorial headlines. */
const instrumentSerif = Instrument_Serif({
  variable: "--font-instrument-serif",
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(getAppUrl()),
  applicationName: siteConfig.name,
  title: {
    default: `${siteConfig.name}: ${siteConfig.tagline}`,
    template: `%s · ${siteConfig.name}`,
  },
  description: siteConfig.description,
  // Hidden from search engines until the launch is approved (SONORA_ALLOW_INDEXING=true; see src/config/indexing.ts).
  robots: isIndexingAllowed() ? { index: true, follow: true } : { index: false, follow: false },
  // The sharing card (the image is src/app/opengraph-image.tsx, found automatically).
  openGraph: { type: "website", siteName: siteConfig.name, title: `${siteConfig.name}: ${siteConfig.tagline}`, description: siteConfig.description, locale: "en_US" },
  twitter: { card: "summary_large_image", title: `${siteConfig.name}: ${siteConfig.tagline}`, description: siteConfig.description },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "dark light",
  // The inline theme script updates this when the visitor picks Arctic Pearl.
  themeColor: THEME_COLORS.dark,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // suppressHydrationWarning: the inline script below sets data-theme before
    // React loads, which is intended and would otherwise log a mismatch.
    <html
      lang="en"
      data-theme="dark"
      data-theme-pref="dark"
      suppressHydrationWarning
      className={`${manrope.variable} ${instrumentSerif.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        {/* Without JavaScript the entrance animations cannot run: show content as is. */}
        <noscript>
          <style>{"[data-fade-in]{opacity:1!important;transform:none!important}"}</style>
        </noscript>
      </head>
      <body className="min-h-dvh font-sans text-ink antialiased">
        <a
          href="#main"
          className="sr-only z-[100] rounded-full bg-[image:var(--btn-bg)] px-5 py-3 text-sm font-semibold text-[color:var(--btn-ink)] focus:not-sr-only focus:fixed focus:top-4 focus:left-4"
        >
          Skip to main content
        </a>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
