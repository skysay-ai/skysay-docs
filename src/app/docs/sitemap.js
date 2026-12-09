import { source } from "@/lib/source";

// Sitemap for /docs pages owned by this app, published at /docs/sitemap.xml
// and referenced from the main app's /sitemap.xml index.
//
// skysay-blog now owns /blog and publishes /blog/sitemap.xml (including the
// three migrated legacy posts), so this sitemap lists only /docs URLs to avoid
// duplicate cross-sitemap submissions and respect sitemaps.org path scope.
const SITE = (process.env.NEXT_PUBLIC_SITE_URL || "https://skysay.ai").replace(/\/$/, "");

function absoluteUrl(pathname) {
  return `${SITE}${pathname === "/" ? "" : pathname}`;
}

export default function sitemap() {
  return source.getPages().map((page) => ({
    url: absoluteUrl(page.url),
    changeFrequency: "weekly",
    priority: page.url === "/docs" ? 0.8 : 0.7,
  }));
}
