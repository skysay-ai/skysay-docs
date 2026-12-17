import "./globals.css";

import { DocsAnalytics } from "@/components/docs-analytics";
import { FALLBACK_SITE_SOCIAL_CARD } from "@/lib/docs-social-card";
import { resolveDocsSite } from "@/lib/docs-structured-data";

// Dimensions are declared because several scrapers (LinkedIn among them) skip
// an image they would otherwise have to fetch and measure first. The card is
// served by the main skysay.ai app behind the same hostname with a content
// hash ?v= from social-card-manifest.json so social caches bust on updates.
const SOCIAL_CARD = FALLBACK_SITE_SOCIAL_CARD;

// Root layout for the standalone docs app. On skysay.ai this app serves
// only /docs, /blog, /llms.txt, /llms-full.txt, /raw and /api/search; the rest
// of the site is a separate app behind the same hostname. Metadata below
// mirrors the site-wide metadata so page <title> and social cards are identical
// at those paths.
export const metadata = {
  title: {
    default: "Skysay - Telephony for AI Agents",
    template: "%s - Skysay",
  },
  description: "Phone numbers, calls, SMS, recordings, transcripts, and compliance-aware onboarding for AI agents.",
  metadataBase: new URL(resolveDocsSite()),
  openGraph: {
    title: "Skysay - Telephony for AI Agents",
    description: "Phone numbers, calls, SMS, recordings, transcripts, and compliance-aware onboarding for AI agents.",
    images: [SOCIAL_CARD],
    siteName: "Skysay",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Skysay - Telephony for AI Agents",
    description: "Phone numbers, calls, SMS, recordings, transcripts, and compliance-aware onboarding for AI agents.",
    images: [SOCIAL_CARD],
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48", type: "image/x-icon" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-48x48.png", sizes: "48x48", type: "image/png" },
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
    shortcut: [{ url: "/favicon.ico", type: "image/x-icon" }],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  manifest: "/site.webmanifest",
};

export const viewport = {
  themeColor: "#1F6BD6",
};

export default function RootLayout({ children }) {
  return (
    <html className="dark" data-scroll-behavior="smooth" lang="en">
      <body>
        {children}
        <DocsAnalytics />
      </body>
    </html>
  );
}
