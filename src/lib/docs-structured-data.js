// Schema.org JSON-LD helpers for /docs pages.
//
// Plain JS (no JSX) so Next.js routes and Node's test runner share the exact
// same structured data builders. Breadcrumbs list only navigable canonical
// ancestors (sidebar folder headings have no landing URLs and are omitted).

import { normalizeDocsSlug } from "./docs-social-card.js";

export const DEFAULT_SITE = "https://skysay.ai";

const NON_ARTICLE_SLUGS = new Set(["", "changelog"]);

export function resolveDocsSite(siteUrl = process.env.NEXT_PUBLIC_SITE_URL) {
  const candidate = String(siteUrl || "").trim();
  if (!candidate) return DEFAULT_SITE;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.origin;
    }
  } catch {
    // Fall back to the canonical production origin on malformed input.
  }
  return DEFAULT_SITE;
}

export const SITE = resolveDocsSite();
export const ORGANIZATION_ID = `${SITE}/#organization`;

export function docsPageJsonLd(slug, data, { siteUrl } = {}) {
  const site = resolveDocsSite(siteUrl);
  const publisher = {
    "@type": "Organization",
    "@id": `${site}/#organization`,
    name: "Skysay",
    url: site,
  };
  const parts = normalizeDocsSlug(slug);
  const slugKey = parts.join("/");
  const url = `${site}/docs${slugKey ? `/${slugKey}` : ""}`;
  const title = String(data?.title || "Documentation").trim();
  const description = String(data?.description || "").trim();
  const isArticle = !NON_ARTICLE_SLUGS.has(slugKey);

  const pageEntity = isArticle
    ? {
        "@type": "TechArticle",
        headline: title,
        description,
        url,
        mainEntityOfPage: url,
        inLanguage: "en",
        publisher,
      }
    : {
        "@type": "WebPage",
        name: title,
        description,
        url,
        inLanguage: "en",
        isPartOf: {
          "@type": "WebSite",
          name: "Skysay",
          url: site,
        },
        publisher,
      };

  const breadcrumbs = [
    { "@type": "ListItem", position: 1, name: "Skysay", item: site },
    { "@type": "ListItem", position: 2, name: "Docs", item: `${site}/docs` },
  ];
  if (slugKey) {
    breadcrumbs.push({ "@type": "ListItem", position: 3, name: title, item: url });
  }

  return {
    "@context": "https://schema.org",
    "@graph": [
      pageEntity,
      {
        "@type": "BreadcrumbList",
        itemListElement: breadcrumbs,
      },
    ],
  };
}

// Escape "<" so a value can never close the enclosing <script> element.
export function jsonLd(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
