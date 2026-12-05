import { ImageResponse } from "next/og";

import {
  DOCS_OG_FOOTER,
  DOCS_OG_HEIGHT,
  DOCS_OG_WIDTH,
  docsOgEyebrow,
  docsOgImageVersion,
  normalizeDocsSlug,
} from "@/lib/docs-social-card";
import {
  buildBrandSocialCardElement,
  loadBrandOgFonts,
} from "@/lib/og/brand-social-card";
import { source } from "@/lib/source";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request, context) {
  const params = await context.params;
  const slug = normalizeDocsSlug(params?.slug);
  const page = source.getPage(slug.length > 0 ? slug : undefined);
  if (!page) {
    return new Response("Not found", {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const expectedVersion = docsOgImageVersion({
    slug,
    title: page.data.title,
    description: page.data.description,
  });
  const requestedVersion = new URL(request.url).searchParams.get("v") || "";
  const cacheControl = requestedVersion && requestedVersion === expectedVersion
    ? "public, max-age=31536000, immutable"
    : "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400";

  const fonts = loadBrandOgFonts();
  const element = buildBrandSocialCardElement({
    eyebrow: docsOgEyebrow(slug),
    headline: page.data.title,
    subtitle: page.data.description || "",
    footer: DOCS_OG_FOOTER,
    themeId: "light",
  });

  return new ImageResponse(element, {
    width: DOCS_OG_WIDTH,
    height: DOCS_OG_HEIGHT,
    fonts,
    headers: {
      "Cache-Control": cacheControl,
      "X-Robots-Tag": "noindex",
    },
  });
}
