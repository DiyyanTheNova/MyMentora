// ---- Path: apps/web/src/app/layout.tsx ----
import "@fontsource/figtree/400.css";
import "@fontsource/figtree/500.css";
import "@fontsource/figtree/600.css";
import "@fontsource/figtree/700.css";
import "@fontsource/kalam/400.css";
import "@fontsource/kalam/700.css";
import "@fontsource/playfair-display/600.css";
import "@fontsource/playfair-display/700.css";
import "@fontsource/hind-siliguri/bengali-400.css";
import "@fontsource/hind-siliguri/bengali-600.css";
import "katex/dist/katex.min.css";
import "./globals.css";

import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { WaterRippleProvider } from "@/components/ripple/WaterRippleProvider";
import { t } from "@/lib/i18n";
import { LocaleProvider } from "@/lib/i18n/LocaleProvider";

const SITE_ORIGIN = "https://lovely-fenglisu-63cd71.netlify.app";
const SITE_TITLE = `${t("brand.name")}: ${t("brand.tagline")}`;
const SITE_DESCRIPTION =
  "An interactive AI whiteboard tutor. Ask a question or drop in a PDF and watch the answer get drawn out step by step.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: {
    url: SITE_ORIGIN,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    type: "website",
  },
  icons: { icon: "/favicon.svg" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#F6F0E4",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Reading request headers opts every page into dynamic rendering, so Next can stamp the
  // per-request CSP nonce (middleware.ts) onto its own scripts.
  await headers();

  return (
    <html lang="en">
      <body>
        <LocaleProvider>
          <WaterRippleProvider>{children}</WaterRippleProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
