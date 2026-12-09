// Docs social preview card helpers backed by the synced canonical kit in
// `src/lib/og/brand-social-card.js` and `src/lib/og/social-card-manifest.json`.
//
// Plain JS (no JSX) so Next.js routes and Node's test runner share the exact
// same metadata, eyebrow, and cache-version calculations.

import crypto from "node:crypto";

import docsMeta from "../../content/docs/meta.json" with { type: "json" };
import { parseDocsSections } from "./docs-sections.js";
import manifest from "./og/social-card-manifest.json" with { type: "json" };

export const DOCS_OG_WIDTH = 1200;
export const DOCS_OG_HEIGHT = 630;
export const DOCS_OG_FOOTER = "skysay.ai/docs";

export const FALLBACK_SITE_SOCIAL_CARD = {
  url: `/brand/social/skysay-og.png?v=${manifest.assets["skysay-og.png"].v}`,
  width: DOCS_OG_WIDTH,
  height: DOCS_OG_HEIGHT,
  alt: "Skysay — the voice platform where AI agents handle real calls.",
};

const SECTION_BY_SLUG = new Map();
for (const section of parseDocsSections(docsMeta.pages || [])) {
  for (const slug of section.slugs) {
    SECTION_BY_SLUG.set(slug, section.title);
  }
}

export function normalizeDocsSlug(slug) {
  if (!Array.isArray(slug) || slug.length === 0) return [];
  return slug.map((part) => String(part || "").trim()).filter(Boolean);
}

export function docsSectionForSlug(slug) {
  const parts = normalizeDocsSlug(slug);
  const key = parts.length === 0 ? "index" : parts.join("/");
  return SECTION_BY_SLUG.get(key) || "";
}

export function docsOgEyebrow(slug) {
  const section = docsSectionForSlug(slug);
  return section ? `SKYSAY DOCS · ${section.toUpperCase()}` : "SKYSAY DOCS";
}

export function docsOgImageVersion({ slug, title, description }) {
  const parts = normalizeDocsSlug(slug);
  const eyebrow = docsOgEyebrow(parts);
  const payload = JSON.stringify([
    manifest.templateRev,
    manifest.rendererSha256,
    manifest.assets["voice-orb-light.png"].v,
    parts.join("/"),
    eyebrow,
    String(title || "").trim(),
    String(description || "").trim(),
  ]);
  return crypto.createHash("sha256").update(payload).digest("hex").slice(0, 12);
}

export function docsOgImageUrl(slug, data) {
  const parts = normalizeDocsSlug(slug);
  const basePath = parts.length > 0
    ? `/docs/og/${parts.map((part) => encodeURIComponent(part)).join("/")}`
    : "/docs/og";
  const version = docsOgImageVersion({
    slug: parts,
    title: data?.title,
    description: data?.description,
  });
  return `${basePath}?v=${version}`;
}

export function docsPageMetadata(slug, data) {
  const parts = normalizeDocsSlug(slug);
  const canonical = `/docs${parts.length > 0 ? `/${parts.join("/")}` : ""}`;
  const title = String(data?.title || "Documentation").trim();
  const htmlTitle = String(data?.seoTitle || "").trim() || title;
  const description = String(data?.description || "").trim();
  const socialTitle = `${title} - Skysay`;
  const image = {
    url: docsOgImageUrl(parts, { title, description }),
    width: DOCS_OG_WIDTH,
    height: DOCS_OG_HEIGHT,
    alt: socialTitle,
  };
  return {
    title: htmlTitle,
    description,
    alternates: { canonical },
    openGraph: {
      title: socialTitle,
      description,
      url: canonical,
      siteName: "Skysay",
      type: "website",
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description,
      images: [image],
    },
  };
}
