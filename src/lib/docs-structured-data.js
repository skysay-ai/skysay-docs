// Schema.org JSON-LD helpers for /docs pages.
//
// Plain JS (no JSX) so Next.js routes and Node's test runner share the exact
// same structured data builders. Breadcrumbs list only navigable canonical
// ancestors (sidebar folder headings have no landing URLs and are omitted).

import { normalizeDocsSlug } from "./docs-social-card.js";

export const SITE = "https://skysay.ai";
export const ORGANIZATION_ID = `${SITE}/#organization`;

const NON_ARTICLE_SLUGS = new Set(["", "changelog"]);

const PUBLISHER = {
  "@type": "Organization",
  "@id": ORGANIZATION_ID,
  name: "Skysay",
  url: SITE,
};

export function docsPageJsonLd(slug, data) {
  const parts = normalizeDocsSlug(slug);
  const slugKey = parts.join("/");
  const url = `${SITE}/docs${slugKey ? `/${slugKey}` : ""}`;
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
        publisher: PUBLISHER,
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
          url: SITE,
        },
        publisher: PUBLISHER,
      };

  const breadcrumbs = [
    { "@type": "ListItem", position: 1, name: "Skysay", item: SITE },
    { "@type": "ListItem", position: 2, name: "Docs", item: `${SITE}/docs` },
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
