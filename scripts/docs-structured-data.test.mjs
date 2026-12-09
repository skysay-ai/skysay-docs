import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { ORGANIZATION_ID, SITE, docsPageJsonLd, jsonLd, resolveDocsSite } from "../src/lib/docs-structured-data.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("root /docs emits WebPage and two-step Skysay -> Docs BreadcrumbList", () => {
  const schema = docsPageJsonLd([], {
    title: "Introduction",
    seoTitle: "AI Phone, Voice & SMS API and MCP Docs",
    description: "Give your AI agent a phone number for calls and SMS.",
  });
  assert.equal(schema["@context"], "https://schema.org");
  assert.equal(Array.isArray(schema["@graph"]), true);
  const [page, crumbs] = schema["@graph"];
  assert.equal(page["@type"], "WebPage");
  assert.equal(page.name, "Introduction");
  assert.equal(page.url, `${SITE}/docs`);
  assert.equal(page.inLanguage, "en");
  assert.equal(page.publisher["@id"], ORGANIZATION_ID);

  assert.equal(crumbs["@type"], "BreadcrumbList");
  assert.deepEqual(crumbs.itemListElement, [
    { "@type": "ListItem", position: 1, name: "Skysay", item: SITE },
    { "@type": "ListItem", position: 2, name: "Docs", item: `${SITE}/docs` },
  ]);
});

test("/docs/changelog emits WebPage rather than TechArticle", () => {
  const schema = docsPageJsonLd(["changelog"], {
    title: "Release log",
    description: "Major Skysay releases.",
  });
  const [page, crumbs] = schema["@graph"];
  assert.equal(page["@type"], "WebPage");
  assert.equal(page.url, `${SITE}/docs/changelog`);
  assert.equal(crumbs.itemListElement.length, 3);
  assert.deepEqual(crumbs.itemListElement[2], {
    "@type": "ListItem",
    position: 3,
    name: "Release log",
    item: `${SITE}/docs/changelog`,
  });
});

test("technical docs guides emit TechArticle with navigable ancestors only (no sidebar folder labels)", () => {
  const schema = docsPageJsonLd(["mcp"], {
    title: "MCP overview",
    seoTitle: "MCP Server for AI Phone Calls & SMS",
    description: "Connect an assistant with OAuth or an API key.",
  });
  const [article, crumbs] = schema["@graph"];
  assert.equal(article["@type"], "TechArticle");
  assert.equal(article.headline, "MCP overview");
  assert.equal(article.url, `${SITE}/docs/mcp`);
  assert.equal(article.mainEntityOfPage, `${SITE}/docs/mcp`);
  assert.equal(article.publisher["@id"], ORGANIZATION_ID);

  assert.deepEqual(crumbs.itemListElement, [
    { "@type": "ListItem", position: 1, name: "Skysay", item: SITE },
    { "@type": "ListItem", position: 2, name: "Docs", item: `${SITE}/docs` },
    { "@type": "ListItem", position: 3, name: "MCP overview", item: `${SITE}/docs/mcp` },
  ]);
});

test("jsonLd escapes angle brackets so values cannot close the script element", () => {
  const raw = jsonLd(docsPageJsonLd(["mcp"], {
    title: "Test </script><script>alert(1)</script>",
    description: "Safe <tag> handling",
  }));
  assert.doesNotMatch(raw, /</);
  const parsed = JSON.parse(raw);
  assert.equal(parsed["@graph"][0].headline, "Test </script><script>alert(1)</script>");
});

test("docsPageJsonLd derives page URL, publisher, and breadcrumbs from NEXT_PUBLIC_SITE_URL / siteUrl", () => {
  const schema = docsPageJsonLd(
    ["mcp"],
    { title: "MCP overview", description: "Connect an assistant." },
    { siteUrl: "https://preview.example.com/" },
  );
  const [article, crumbs] = schema["@graph"];
  assert.equal(article.url, "https://preview.example.com/docs/mcp");
  assert.equal(article.mainEntityOfPage, "https://preview.example.com/docs/mcp");
  assert.equal(article.publisher.url, "https://preview.example.com");
  assert.equal(article.publisher["@id"], "https://preview.example.com/#organization");
  assert.deepEqual(
    crumbs.itemListElement.map((item) => item.item),
    [
      "https://preview.example.com",
      "https://preview.example.com/docs",
      "https://preview.example.com/docs/mcp",
    ],
  );
});

test("resolveDocsSite normalizes valid HTTP(S) origins and falls back on malformed values", () => {
  assert.equal(resolveDocsSite("https://preview.example.com//"), "https://preview.example.com");
  assert.equal(resolveDocsSite("https://preview.example.com:8443/sub?x=1#frag"), "https://preview.example.com:8443");
  assert.equal(resolveDocsSite("http://127.0.0.1:3113/"), "http://127.0.0.1:3113");
  assert.equal(resolveDocsSite("javascript:alert(1)"), "https://skysay.ai");
  assert.equal(resolveDocsSite("not-a-url"), "https://skysay.ai");
  assert.equal(resolveDocsSite(""), "https://skysay.ai");

  const layoutSource = fs.readFileSync(path.join(ROOT, "src/app/layout.jsx"), "utf8");
  const sitemapSource = fs.readFileSync(path.join(ROOT, "src/app/docs/sitemap.js"), "utf8");
  assert.match(layoutSource, /resolveDocsSite/);
  assert.match(sitemapSource, /resolveDocsSite/);
});

test("docs route renders the JSON-LD script inside its main DocsPage landmark", () => {
  const routeSource = fs.readFileSync(
    path.join(ROOT, "src/app/docs/[[...slug]]/page.jsx"),
    "utf8",
  );
  assert.match(routeSource, /<DocsPage[^>]*role="main"[\s\S]*<script[\s\S]*application\/ld\+json[\s\S]*docsPageJsonLd/);
});
