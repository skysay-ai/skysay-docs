import { resolveDocsSite } from "@/lib/docs-structured-data";
import dates from "../../../.source/content-dates.json";
import { source } from "@/lib/source";

// Sitemap for /docs pages owned by this app, published at /docs/sitemap.xml
// and referenced from the main app's /sitemap.xml index.
//
// skysay-blog now owns /blog and publishes /blog/sitemap.xml (including the
// three migrated legacy posts), so this sitemap lists only /docs URLs to avoid
// duplicate cross-sitemap submissions and respect sitemaps.org path scope.
function absoluteUrl(site, pathname) {
  return `${site}${pathname === "/" ? "" : pathname}`;
}

export default function sitemap() {
  const site = resolveDocsSite();
  return source.getPages().map((page) => ({
    url: absoluteUrl(site, page.url),
    ...(dates[page.url] ? { lastModified: dates[page.url] } : {}),
    changeFrequency: "weekly",
    priority: page.url === "/docs" ? 0.8 : 0.7,
  }));
}
