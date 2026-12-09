import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { ImageResponse } from "next/og.js";

import {
  DOCS_OG_FOOTER,
  DOCS_OG_HEIGHT,
  DOCS_OG_WIDTH,
  FALLBACK_SITE_SOCIAL_CARD,
  docsOgEyebrow,
  docsOgImageUrl,
  docsOgImageVersion,
  docsPageMetadata,
} from "../src/lib/docs-social-card.js";
import {
  buildBrandSocialCardElement,
  loadBrandOgFonts,
} from "../src/lib/og/brand-social-card.js";
import manifest from "../src/lib/og/social-card-manifest.json" with { type: "json" };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OG_DIR = path.join(ROOT, "src/lib/og");

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

test("vendored social card kit matches social-card-manifest.json byte-for-byte", () => {
  assert.equal(manifest.schema, "skysay.social-card-manifest.v1");
  assert.equal(
    sha256File(path.join(OG_DIR, "brand-social-card.js")),
    manifest.rendererSha256,
    "brand-social-card.js drifted from manifest; re-sync from skysay",
  );
  assert.equal(
    sha256File(path.join(OG_DIR, "voice-orb-light.png")),
    manifest.assets["voice-orb-light.png"].sha256,
    "voice-orb-light.png drifted from manifest; re-sync from skysay",
  );
  for (const [fontName, expectedSha] of Object.entries(manifest.coreFonts)) {
    const fontPath = path.join(OG_DIR, "fonts", fontName);
    assert.ok(fs.existsSync(fontPath), `missing synced font ${fontName}`);
    assert.equal(sha256File(fontPath), expectedSha, `${fontName} drifted from manifest`);
  }
});

test("root layout fallback card carries content-hashed ?v= query string", () => {
  const expectedV = manifest.assets["skysay-og.png"].v;
  assert.equal(FALLBACK_SITE_SOCIAL_CARD.url, `/brand/social/skysay-og.png?v=${expectedV}`);
  assert.equal(FALLBACK_SITE_SOCIAL_CARD.width, 1200);
  assert.equal(FALLBACK_SITE_SOCIAL_CARD.height, 630);
});

test("docsPageMetadata emits page-specific og:title, og:description, and versioned /docs/og URL", () => {
  assert.equal(docsOgEyebrow(["changelog"]), "SKYSAY DOCS · RELEASE LOG");
  assert.equal(docsOgEyebrow([]), "SKYSAY DOCS · GET STARTED");
  assert.equal(docsOgEyebrow(["public-link"]), "SKYSAY DOCS · GUIDES");
  assert.equal(docsOgEyebrow(["mcp"]), "SKYSAY DOCS · MCP TOOLS");

  const meta = docsPageMetadata(["changelog"], {
    title: "Release log",
    description: "Major Skysay releases, with links to the features and guides you can use today.",
  });
  assert.equal(meta.title, "Release log");
  assert.equal(meta.alternates.canonical, "/docs/changelog");
  assert.equal(meta.openGraph.title, "Release log - Skysay");
  assert.equal(meta.openGraph.description, "Major Skysay releases, with links to the features and guides you can use today.");
  assert.equal(meta.twitter.title, "Release log - Skysay");
  assert.equal(meta.twitter.card, "summary_large_image");
  assert.match(meta.openGraph.images[0].url, /^\/docs\/og\/changelog\?v=[a-f0-9]{12}$/);
  assert.deepEqual(meta.twitter.images, meta.openGraph.images);

  // Changing title or description changes the cache-busting ?v= version.
  const v1 = docsOgImageVersion({ slug: ["changelog"], title: "Release log", description: "One" });
  const v2 = docsOgImageVersion({ slug: ["changelog"], title: "Release log", description: "Two" });
  assert.notEqual(v1, v2);

  // Root docs page maps to /docs/og?v=...
  assert.match(docsOgImageUrl([], { title: "Introduction", description: "Intro" }), /^\/docs\/og\?v=[a-f0-9]{12}$/);
});

test("canonical renderer produces real 1200x630 PNGs for Release log and docs pages", async () => {
  const fonts = loadBrandOgFonts();
  for (const sample of [
    {
      slug: ["changelog"],
      title: "Release log",
      description: "Major Skysay releases, with links to the features and guides you can use today.",
    },
    {
      slug: [],
      title: "Introduction",
      description: "Give your AI agent a phone number for calls and SMS. Connect your application with REST or your AI assistant with MCP.",
    },
    {
      slug: ["public-link"],
      title: "Public link",
      description: "Share an AI agent on the web with its own customizable social preview card.",
    },
  ]) {
    const response = new ImageResponse(
      buildBrandSocialCardElement({
        eyebrow: docsOgEyebrow(sample.slug),
        headline: sample.title,
        subtitle: sample.description,
        footer: DOCS_OG_FOOTER,
        themeId: "light",
      }),
      { width: DOCS_OG_WIDTH, height: DOCS_OG_HEIGHT, fonts },
    );
    const png = Buffer.from(await response.arrayBuffer());
    assert.equal(png.subarray(1, 4).toString(), "PNG", `invalid PNG for ${sample.title}`);
    assert.equal(png.readUInt32BE(16), 1200);
    assert.equal(png.readUInt32BE(20), 630);
    assert.ok(png.length > 50_000, `PNG unexpectedly tiny (${png.length}B) for ${sample.title}`);
  }
});

test("optional seoTitle overrides HTML title only without changing OG/Twitter metadata or image hash", () => {
  const base = docsPageMetadata(["mcp"], {
    title: "MCP overview",
    description: "Connect an assistant with OAuth or an API key.",
  });
  const withSeoTitle = docsPageMetadata(["mcp"], {
    title: "MCP overview",
    seoTitle: "MCP Server for AI Phone Calls & SMS",
    description: "Connect an assistant with OAuth or an API key.",
  });
  assert.equal(base.title, "MCP overview");
  assert.equal(withSeoTitle.title, "MCP Server for AI Phone Calls & SMS");
  assert.equal(withSeoTitle.openGraph.title, base.openGraph.title);
  assert.equal(withSeoTitle.twitter.title, base.twitter.title);
  assert.deepEqual(withSeoTitle.openGraph.images, base.openGraph.images);
  assert.deepEqual(withSeoTitle.twitter.images, base.twitter.images);

  // Blank seoTitle falls back to title.
  const blank = docsPageMetadata([], {
    title: "Introduction",
    seoTitle: "   ",
    description: "Intro",
  });
  assert.equal(blank.title, "Introduction");
});
