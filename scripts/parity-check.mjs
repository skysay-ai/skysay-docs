#!/usr/bin/env node
/**
 * URL parity gate for the docs migration.
 *
 * Enumerates every URL this app owns and compares it against the currently
 * live site, asserting status, <title> and first <h1> match. The URL list is
 * the UNION of three sources so a page that was never ported still shows up:
 *
 *   1. the local content tree (content/docs/**.mdx, content/blog/**.mdx)
 *   2. this app's own sitemap (/docs/sitemap.xml)
 *   3. the live site's sitemap, filtered to the prefixes this app serves
 *
 * Also checks the redirect, the rewrites that back the `.md` URLs, the two
 * llms corpora (byte-diffed against live), search, and the www canonical host.
 *
 * Usage:
 *   node scripts/parity-check.mjs
 *   node scripts/parity-check.mjs --local http://127.0.0.1:3000 --live https://skysay.ai
 *   node scripts/parity-check.mjs --no-live      # local-only assertions
 *   node scripts/parity-check.mjs --json report.json
 */
import { execFileSync } from "node:child_process";
import { readdir, readFile, writeFile } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import nextEnv from "@next/env";
import { frontmatter } from "fumadocs-core/content/md/frontmatter";
import { docsPageMetadata } from "../src/lib/docs-social-card.js";
import { resolveDocsSite } from "../src/lib/docs-structured-data.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const loadEnvConfig = nextEnv.loadEnvConfig || nextEnv.default?.loadEnvConfig;
if (typeof loadEnvConfig === "function") {
  loadEnvConfig(ROOT, false, { info() {}, error() {} });
}

const args = process.argv.slice(2);
function flag(name, fallback) {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : args[i + 1];
}
const LOCAL = (flag("local", "http://127.0.0.1:3000") || "").replace(/\/$/, "");
const LIVE = (flag("live", "https://skysay.ai") || "").replace(/\/$/, "");
const CHECK_LIVE = !args.includes("--no-live");
const JSON_OUT = flag("json", null);
const SITE_URL_OVERRIDE = flag("site-url", null);

const results = [];
function record(check, target, ok, detail) {
  results.push({ check, target, ok, detail });
  const mark = ok ? "PASS" : "FAIL";
  process.stdout.write(`${mark.padEnd(4)}  ${check.padEnd(22)}  ${target}${detail ? `  — ${detail}` : ""}\n`);
}

// --------------------------------------------------------------------------
// HTTP
// --------------------------------------------------------------------------

/** Raw request so we can set a Host header (undici forbids overriding it). */
function request(url, { host, method = "GET", redirect = "follow", depth = 0 } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };
    let u;
    try {
      u = new URL(url);
    } catch (err) {
      finish(reject, err);
      return;
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      finish(reject, new Error(`unsupported protocol for ${url}`));
      return;
    }
    const mod = u.protocol === "https:" ? https : http;
    const headers = { "user-agent": "skysay-docs-parity/1.0", accept: "*/*" };
    if (host) headers.host = host;
    const req = mod.request(
      { protocol: u.protocol, hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("aborted", () => finish(reject, new Error(`response aborted for ${url}`)));
        res.on("error", (err) => finish(reject, err));
        res.on("close", () => {
          if (!settled && res.complete === false) {
            finish(reject, new Error(`truncated response for ${url}`));
          }
        });
        res.on("end", () => {
          if (res.complete === false) {
            finish(reject, new Error(`incomplete response for ${url}`));
            return;
          }
          const rawBody = Buffer.concat(chunks);
          const body = rawBody.toString("utf8");
          const status = res.statusCode;
          const location = res.headers.location ?? null;
          if (redirect === "follow" && location && status >= 300 && status < 400 && depth < 5) {
            let next;
            try {
              next = new URL(location, url).toString();
            } catch (err) {
              finish(reject, err);
              return;
            }
            finish(resolve, request(next, { host, method, redirect, depth: depth + 1 }));
            return;
          }
          finish(resolve, { status, headers: res.headers, body, rawBody, url });
        });
      },
    );
    req.on("error", (err) => finish(reject, err));
    req.setTimeout(30000, () => req.destroy(new Error("timeout")));
    req.end();
  });
}

// --------------------------------------------------------------------------
// HTML helpers
// --------------------------------------------------------------------------

// WHATWG HTML5 §13.2.5.80 numeric character reference replacement table (0x00 and C1 controls).
const HTML5_NUMERIC_REPLACEMENTS = {
  0x00: "\uFFFD",
  0x80: "\u20AC",
  0x82: "\u201A",
  0x83: "\u0192",
  0x84: "\u201E",
  0x85: "\u2026",
  0x86: "\u2020",
  0x87: "\u2021",
  0x88: "\u02C6",
  0x89: "\u2030",
  0x8A: "\u0160",
  0x8B: "\u2039",
  0x8C: "\u0152",
  0x8E: "\u017D",
  0x91: "\u2018",
  0x92: "\u2019",
  0x93: "\u201C",
  0x94: "\u201D",
  0x95: "\u2022",
  0x96: "\u2013",
  0x97: "\u2014",
  0x98: "\u02DC",
  0x99: "\u2122",
  0x9A: "\u0161",
  0x9B: "\u203A",
  0x9C: "\u0153",
  0x9E: "\u017E",
  0x9F: "\u0178",
};

const FALLBACK_HTML_ENTITIES = {
  "amp;": "&",
  amp: "&",
  "AMP;": "&",
  AMP: "&",
  "lt;": "<",
  lt: "<",
  "LT;": "<",
  LT: "<",
  "gt;": ">",
  gt: ">",
  "GT;": ">",
  GT: ">",
  "quot;": '"',
  quot: '"',
  "QUOT;": '"',
  QUOT: '"',
  "apos;": "'",
  "copy;": "\u00A9",
  copy: "\u00A9",
};

let html5EntitiesCache = null;
function getHtml5Entities() {
  if (html5EntitiesCache) return html5EntitiesCache;
  try {
    const raw = execFileSync("python3", ["-c", "import html.entities, json; print(json.dumps(html.entities.html5))"], {
      encoding: "utf8",
      maxBuffer: 4 * 1024 * 1024,
    });
    html5EntitiesCache = JSON.parse(raw);
  } catch {
    html5EntitiesCache = FALLBACK_HTML_ENTITIES;
  }
  return html5EntitiesCache;
}

// Single-pass WHATWG HTML5 text character-reference decoder implementing
// longest-prefix named reference matching (including legacy semicolon-less
// references like "&copy 2026" and "&notit;"), case-accurate HTML5 entities,
// and WHATWG numeric character reference replacement rules.
function decodeEntities(s) {
  if (!s.includes("&")) return s;
  const entities = getHtml5Entities();
  return s.replace(/&(#[0-9]+;?|#[xX][0-9a-fA-F]+;?|[^\t\n\f <&#;]{1,32};?)/g, (_, ref) => {
    if (ref[0] === "#") {
      const digits = ref.endsWith(";") ? ref.slice(1, -1) : ref.slice(1);
      const cp = digits[0] === "x" || digits[0] === "X"
        ? parseInt(digits.slice(1), 16)
        : Number(digits);
      if (Object.hasOwn(HTML5_NUMERIC_REPLACEMENTS, cp)) {
        return HTML5_NUMERIC_REPLACEMENTS[cp];
      }
      if (!Number.isInteger(cp) || cp < 0 || (cp >= 0xd800 && cp <= 0xdfff) || cp > 0x10ffff) {
        return "\uFFFD";
      }
      return String.fromCodePoint(cp);
    }
    if (Object.hasOwn(entities, ref)) {
      return entities[ref];
    }
    for (let len = ref.length - 1; len >= 2; len -= 1) {
      const prefix = ref.slice(0, len);
      if (Object.hasOwn(entities, prefix)) {
        return entities[prefix] + ref.slice(len);
      }
    }
    return `&${ref}`;
  });
}

function normalizeWhitespace(s) {
  return String(s).replace(/\s+/g, " ").trim();
}

const SITEMAP_NS = "http://www.sitemaps.org/schemas/sitemap/0.9";
const SITEMAP_XML_PARSER_PY = String.raw`
import json, sys, xml.parsers.expat

SITEMAP_NS = "http://www.sitemaps.org/schemas/sitemap/0.9"
raw_bytes = sys.stdin.buffer.read()
urls = []
errors = []
stack = []
root_tag = None
entry_tag = None
loc_active = False
loc_chunks = []
loc_has_child = False
loc_seen_in_entry = 0

parser = xml.parsers.expat.ParserCreate(encoding="UTF-8", namespace_separator=" ")
parser.buffer_text = True

def on_xml_decl(version, encoding, _standalone):
    if version != "1.0":
        errors.append(f"invalid XML declaration version: {version!r}")
    if encoding is not None and encoding.lower() != "utf-8":
        errors.append(f"non-UTF-8 XML declaration encoding: {encoding!r}")

def on_doctype(*_args):
    errors.append("DOCTYPE declarations are not allowed in sitemaps")

def on_start(name, _attrs):
    global root_tag, entry_tag, loc_active, loc_chunks, loc_has_child, loc_seen_in_entry
    if root_tag is None:
        root_tag = name
        if name == f"{SITEMAP_NS} urlset":
            entry_tag = f"{SITEMAP_NS} url"
        elif name == f"{SITEMAP_NS} sitemapindex":
            entry_tag = f"{SITEMAP_NS} sitemap"
    if loc_active:
        loc_has_child = True
        errors.append(f"unexpected child element inside <loc>: {name}")
    parent = stack[-1] if stack else None
    if entry_tag and name == entry_tag and parent == root_tag:
        loc_seen_in_entry = 0
    if entry_tag and name == f"{SITEMAP_NS} loc":
        if parent == entry_tag and len(stack) == 2:
            loc_active = True
            loc_chunks = []
            loc_has_child = False
            loc_seen_in_entry += 1
            if loc_seen_in_entry > 1:
                errors.append("duplicate <loc> inside sitemap entry")
        else:
            errors.append(f"<loc> must be a direct child of <{entry_tag.split()[-1]}>")
    stack.append(name)

def on_data(data):
    if loc_active:
        loc_chunks.append(data)

def on_end(name):
    global loc_active, loc_chunks, loc_has_child
    stack.pop()
    if loc_active and name == f"{SITEMAP_NS} loc":
        if not loc_has_child:
            trimmed = "".join(loc_chunks).strip()
            if not trimmed:
                errors.append("empty <loc>")
            else:
                urls.append(trimmed)
        loc_active = False
        loc_chunks = []
        loc_has_child = False
    elif entry_tag and name == entry_tag and len(stack) == 1 and loc_seen_in_entry == 0:
        errors.append(f"<{entry_tag.split()[-1]}> missing required <loc>")

parser.XmlDeclHandler = on_xml_decl
parser.StartDoctypeDeclHandler = on_doctype
parser.StartElementHandler = on_start
parser.CharacterDataHandler = on_data
parser.EndElementHandler = on_end

valid_utf8 = True
if b"\x00" in raw_bytes:
    errors.append("NUL bytes are forbidden in UTF-8 XML 1.0 sitemaps")
    valid_utf8 = False
else:
    try:
        raw_bytes.decode("utf-8")
    except UnicodeDecodeError as exc:
        errors.append(f"sitemap response is not valid UTF-8: {exc}")
        valid_utf8 = False

if valid_utf8:
    try:
        parser.Parse(raw_bytes, True)
    except xml.parsers.expat.ExpatError as exc:
        errors.append(f"XML parse error: {exc}")

print(json.dumps({"root": root_tag, "urls": urls, "errors": errors}))
`;

function parseSitemapXml(xmlInput) {
  const inputBytes = Buffer.isBuffer(xmlInput) ? xmlInput : Buffer.from(String(xmlInput || ""), "utf8");
  let rawOut;
  try {
    rawOut = execFileSync("python3", ["-c", SITEMAP_XML_PARSER_PY], {
      input: inputBytes,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (err) {
    return {
      root: null,
      urls: [],
      errors: [`XML parser invocation failed: ${err instanceof Error ? err.message : String(err)}`],
    };
  }
  const parsedXml = JSON.parse(rawOut);
  const urls = [];
  const errors = [...parsedXml.errors];
  for (const rawUrl of parsedXml.urls) {
    if (/[\s\u0000-\u001f\u007f]/.test(rawUrl)) {
      errors.push(`invalid whitespace in <loc>: ${rawUrl.slice(0, 60)}`);
      continue;
    }
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        errors.push(`unsupported protocol in <loc>: ${rawUrl}`);
      } else {
        urls.push(parsed);
      }
    } catch {
      errors.push(`invalid URL in <loc>: ${rawUrl.slice(0, 60)}`);
    }
  }
  return { root: parsedXml.root, urls, errors };
}

async function readDocSeoTitleOverrides(dir) {
  const out = new Map();
  async function walk(current, prefix) {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(full, [...prefix, entry.name]);
      } else if (entry.name.endsWith(".mdx")) {
        const base = entry.name.replace(/\.mdx$/, "");
        const slug = base === "index" ? prefix : [...prefix, base];
        const route = slug.length ? `/docs/${slug.join("/")}` : "/docs";
        const src = await readFile(full, "utf8");
        const { data } = frontmatter(src);
        if (!data || typeof data !== "object") continue;
        const effectiveTitle = docsPageMetadata(slug, data).title;
        const fallbackTitle = docsPageMetadata(slug, { ...data, seoTitle: undefined }).title;
        if (effectiveTitle !== fallbackTitle) {
          out.set(route, { title: fallbackTitle, seoTitle: effectiveTitle });
        }
      }
    }
  }
  await walk(dir, []);
  return out;
}

function decompressSitemapBody(res) {
  let buf = res.rawBody ?? Buffer.from(String(res.body || ""), "utf8");
  const ceList = String(res.headers?.["content-encoding"] || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const mediaType = String(res.headers?.["content-type"] || "").split(";")[0].trim().toLowerCase();
  let isGzPath = false;
  try {
    isGzPath = new URL(res.url || "http://invalid").pathname.toLowerCase().endsWith(".gz");
  } catch {
    isGzPath = false;
  }

  // Peel HTTP Content-Encoding layers in reverse application order (RFC 9110 §8.4).
  let decodedHttpGzip = false;
  for (let i = ceList.length - 1; i >= 0; i -= 1) {
    const enc = ceList[i];
    if (enc === "identity") continue;
    if (enc === "gzip" || enc === "x-gzip") {
      try {
        buf = gunzipSync(buf);
        decodedHttpGzip = true;
      } catch (err) {
        return { buf: null, error: `gzip content-encoding decode failed: ${err instanceof Error ? err.message : String(err)}` };
      }
    } else {
      return { buf: null, error: `unsupported sitemap content-encoding: ${enc}` };
    }
  }

  // Then peel the .xml.gz file layer only when the resource itself is declared
  // as a gzipped sitemap (.gz path or explicit gzip media type), never blindly
  // peeling an unadvertised extra gzip layer from plain XML or media-type params.
  // Content-Encoding: identity is a no-op and must not satisfy gzip file decoding.
  const isGzipFileResource = isGzPath || mediaType === "application/gzip" || mediaType === "application/x-gzip";
  const hasGzipMagic = buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b;
  if (isGzipFileResource && (hasGzipMagic || !decodedHttpGzip)) {
    try {
      buf = gunzipSync(buf);
    } catch (err) {
      return { buf: null, error: `gzip sitemap file decode failed: ${err instanceof Error ? err.message : String(err)}` };
    }
  }

  return { buf, error: null };
}

function parseSitemapResponse(res) {
  const { buf, error } = decompressSitemapBody(res);
  if (error) {
    return { root: null, urls: [], errors: [error] };
  }
  return parseSitemapXml(buf);
}

function scanTagEnd(html, startLt) {
  let j = startLt + 1;
  let quote = null;
  while (j < html.length) {
    const ch = html[j];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ">") {
      return j + 1;
    }
    j += 1;
  }
  return html.length;
}

function skipRawTextElement(html, startAfterOpen, tagName) {
  const closeRe = new RegExp(`</${tagName}(?=[\\s/>]|$)`, "i");
  const m = closeRe.exec(html.slice(startAfterOpen));
  return m ? scanTagEnd(html, startAfterOpen + m.index) : html.length;
}

function isForeignSelfClosing(tagText) {
  const trimmed = tagText.trimEnd();
  if (!trimmed.endsWith("/")) return false;
  const beforeSlash = trimmed.slice(0, -1);
  // Genuine XML self-closing syntax: <tag/>, <tag />, or <tag a="b"/> — never an unquoted attr value like data-path=/docs/
  return /^[A-Za-z][\w:-]*$/.test(beforeSlash) || /[\s"']$/.test(beforeSlash);
}

function titleOf(html) {
  let i = 0;
  let foreignDepth = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt === -1) return null;
    if (html.startsWith("<!--", lt)) {
      const endComment = html.indexOf("-->", lt + 4);
      i = endComment === -1 ? html.length : endComment + 3;
      continue;
    }
    if (!/[A-Za-z/?!]/.test(html[lt + 1] || "")) {
      i = lt + 1;
      continue;
    }
    const end = scanTagEnd(html, lt);
    const tagText = html.slice(lt + 1, end - 1);
    if (/^(?:svg|math)(?:[\s/>]|$)/i.test(tagText)) {
      if (!isForeignSelfClosing(tagText)) foreignDepth += 1;
      i = end;
      continue;
    }
    if (/^\/\s*(?:svg|math)(?:\s|$)/i.test(tagText)) {
      if (foreignDepth > 0) foreignDepth -= 1;
      i = end;
      continue;
    }
    if (foreignDepth === 0) {
      const rawElem = tagText.match(/^(script|style|textarea|xmp|iframe|noembed|noframes)(?:[\s/>]|$)/i);
      if (rawElem) {
        i = skipRawTextElement(html, end, rawElem[1]);
        continue;
      }
      if (/^title(?:[\s/>]|$)/i.test(tagText)) {
        const closeM = /<\/title(?=[\s/>]|$)/i.exec(html.slice(end));
        const inner = closeM ? html.slice(end, end + closeM.index) : html.slice(end);
        return normalizeWhitespace(decodeEntities(inner));
      }
    }
    i = end;
  }
  return null;
}

// Quote- and comment-aware <h1> text extractor: locates both <h1> and its
// matching </h1> while respecting quoted attributes (including </h1> or >
// inside attribute values), unquoted attribute slashes, foreign <svg>/<math>
// namespaces, HTML raw-text elements (<script>, <style>, etc.), and decodes
// each text node independently so character references cannot cross elements.
function firstHeadingOf(html) {
  let i = 0;
  let outerForeignDepth = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt === -1) return null;
    if (html.startsWith("<!--", lt)) {
      const endComment = html.indexOf("-->", lt + 4);
      i = endComment === -1 ? html.length : endComment + 3;
      continue;
    }
    if (!/[A-Za-z/?!]/.test(html[lt + 1] || "")) {
      i = lt + 1;
      continue;
    }
    const end = scanTagEnd(html, lt);
    const tagText = html.slice(lt + 1, end - 1);
    if (/^(?:svg|math)(?:[\s/>]|$)/i.test(tagText)) {
      if (!isForeignSelfClosing(tagText)) outerForeignDepth += 1;
      i = end;
      continue;
    }
    if (/^\/\s*(?:svg|math)(?:\s|$)/i.test(tagText)) {
      if (outerForeignDepth > 0) outerForeignDepth -= 1;
      i = end;
      continue;
    }
    if (outerForeignDepth === 0) {
      const rawElem = tagText.match(/^(script|style|title|textarea|xmp|iframe|noembed|noframes)(?:[\s/>]|$)/i);
      if (rawElem) {
        i = skipRawTextElement(html, end, rawElem[1]);
        continue;
      }
      if (/^h1(?:[\s/>]|$)/i.test(tagText)) {
        const parts = [];
        let k = end;
        let innerForeignDepth = 0;
        while (k < html.length) {
          const nextLt = html.indexOf("<", k);
          if (nextLt === -1) {
            parts.push(decodeEntities(html.slice(k)));
            break;
          }
          if (nextLt > k) {
            parts.push(decodeEntities(html.slice(k, nextLt)));
          }
          if (html.startsWith("<!--", nextLt)) {
            const endComment = html.indexOf("-->", nextLt + 4);
            k = endComment === -1 ? html.length : endComment + 3;
            continue;
          }
          if (!/[A-Za-z/?!]/.test(html[nextLt + 1] || "")) {
            parts.push("<");
            k = nextLt + 1;
            continue;
          }
          const innerEnd = scanTagEnd(html, nextLt);
          const innerTag = html.slice(nextLt + 1, innerEnd - 1);
          if (/^(?:svg|math)(?:[\s/>]|$)/i.test(innerTag)) {
            if (!isForeignSelfClosing(innerTag)) innerForeignDepth += 1;
            k = innerEnd;
            continue;
          }
          if (/^\/\s*(?:svg|math)(?:\s|$)/i.test(innerTag)) {
            if (innerForeignDepth > 0) innerForeignDepth -= 1;
            k = innerEnd;
            continue;
          }
          if (innerForeignDepth === 0) {
            const innerRaw = innerTag.match(/^(script|style|title|textarea|xmp|iframe|noembed|noframes)(?:[\s/>]|$)/i);
            if (innerRaw) {
              k = skipRawTextElement(html, innerEnd, innerRaw[1]);
              continue;
            }
            if (/^\/\s*h1(?:\s|$)/i.test(innerTag)) {
              break;
            }
          }
          k = innerEnd;
        }
        return normalizeWhitespace(parts.join(""));
      }
    }
    i = end;
  }
  return null;
}

// --------------------------------------------------------------------------
// URL enumeration
// --------------------------------------------------------------------------

async function mdxSlugs(dir) {
  const out = [];
  async function walk(current, prefix) {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        await walk(path.join(current, entry.name), [...prefix, entry.name]);
      } else if (entry.name.endsWith(".mdx")) {
        const base = entry.name.replace(/\.mdx$/, "");
        out.push(base === "index" ? prefix : [...prefix, base]);
      }
    }
  }
  await walk(dir, []);
  return out;
}

// The live root sitemap is a <urlset> today, but becomes a <sitemapindex> once
// SCH-334's private-side PR deploys (that app stops listing docs URLs directly
// and points at this app's /docs/sitemap.xml instead). <loc> means a child
// sitemap in an index and a page in a urlset, so resolve one level of
// indirection rather than silently comparing pages against sitemap URLs — which
// would report every docs page as "not in live sitemap".
async function livePageUrls(rootUrl) {
  const errors = [];
  let root;
  try {
    root = await request(rootUrl);
  } catch (err) {
    errors.push(`live sitemap ${rootUrl} request failed: ${err instanceof Error ? err.message : String(err)}`);
    return { urls: [], errors };
  }
  if (root.status !== 200) {
    errors.push(`live sitemap ${rootUrl} returned status ${root.status}`);
    return { urls: [], errors };
  }
  const parsedRoot = parseSitemapResponse(root);
  if (parsedRoot.errors.length) {
    errors.push(...parsedRoot.errors.map((e) => `${rootUrl}: ${e}`));
  }
  if (parsedRoot.root === `${SITEMAP_NS} urlset`) {
    return { urls: parsedRoot.urls.map((u) => u.toString()), errors };
  }
  if (parsedRoot.root !== `${SITEMAP_NS} sitemapindex`) {
    errors.push(`${rootUrl}: unexpected root element <${parsedRoot.root || "none"}>`);
    return { urls: [], errors };
  }
  const pages = [];
  for (const child of parsedRoot.urls) {
    const childUrl = child.toString();
    let res;
    try {
      res = await request(childUrl);
    } catch (err) {
      errors.push(`live child sitemap ${childUrl} request failed: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }
    if (res.status !== 200) {
      errors.push(`live child sitemap ${childUrl} returned status ${res.status}`);
      continue;
    }
    const parsedChild = parseSitemapResponse(res);
    if (parsedChild.errors.length) {
      errors.push(...parsedChild.errors.map((e) => `${childUrl}: ${e}`));
    }
    if (parsedChild.root !== `${SITEMAP_NS} urlset`) {
      errors.push(`${childUrl}: unexpected root element <${parsedChild.root || "none"}>`);
      continue;
    }
    pages.push(...parsedChild.urls.map((u) => u.toString()));
  }
  return { urls: pages, errors };
}

function pathOf(url) {
  try {
    return new URL(url).pathname.replace(/\/$/, "") || "/";
  } catch {
    return url;
  }
}

const OWNED_PREFIXES = ["/docs", "/blog"];
function isOwned(p) {
  return OWNED_PREFIXES.some((prefix) => p === prefix || p.startsWith(`${prefix}/`));
}

// --------------------------------------------------------------------------
// Checks
// --------------------------------------------------------------------------

async function comparePage(p, seoTitleOverrides) {
  let local;
  try {
    local = await request(`${LOCAL}${p}`);
  } catch (err) {
    record("page", p, false, `local request failed: ${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  const localTitle = titleOf(local.body);
  const localHeading = firstHeadingOf(local.body);

  if (local.status !== 200) {
    record("page", p, false, `local status ${local.status}`);
    return;
  }
  if (!localTitle) {
    record("page", p, false, "local page has no <title>");
    return;
  }

  const override = seoTitleOverrides.get(p);
  const expectedLocalSeoTitle = override ? normalizeWhitespace(`${override.seoTitle} - Skysay`) : null;
  if (expectedLocalSeoTitle && localTitle !== expectedLocalSeoTitle) {
    record("page", p, false, `local title "${localTitle}" does not match configured seoTitle "${expectedLocalSeoTitle}"`);
    return;
  }

  if (!CHECK_LIVE) {
    record("page", p, true, `title="${localTitle}" h1="${localHeading}"`);
    return;
  }

  let live;
  try {
    live = await request(`${LIVE}${p}`);
  } catch (err) {
    record("page", p, false, `live request failed: ${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  const liveTitle = titleOf(live.body);
  const liveHeading = firstHeadingOf(live.body);
  const problems = [];
  if (live.status !== local.status) problems.push(`status ${local.status} vs live ${live.status}`);
  if (override) {
    const previousLiveTitle = override.title ? normalizeWhitespace(`${override.title} - Skysay`) : null;
    if (liveTitle !== localTitle && liveTitle !== previousLiveTitle) {
      problems.push(`title "${localTitle}" vs live "${liveTitle}" (expected "${localTitle}" or pre-deploy "${previousLiveTitle}")`);
    }
  } else if (liveTitle !== localTitle) {
    problems.push(`title "${localTitle}" vs live "${liveTitle}"`);
  }
  if (liveHeading !== localHeading) problems.push(`h1 "${localHeading}" vs live "${liveHeading}"`);
  record("page", p, problems.length === 0, problems.join("; ") || `200 · "${localTitle}"`);
}

async function compareRaw(p) {
  let local;
  try {
    local = await request(`${LOCAL}${p}`);
  } catch (err) {
    record("raw-markdown", p, false, `local request failed: ${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  const problems = [];
  if (local.status !== 200) problems.push(`local status ${local.status}`);
  const ctype = String(local.headers["content-type"] || "");
  if (!ctype.startsWith("text/markdown")) problems.push(`local content-type ${ctype}`);
  if (local.body.trim().length === 0) problems.push("local body empty");

  if (CHECK_LIVE) {
    try {
      const live = await request(`${LIVE}${p}`);
      if (live.status !== local.status) problems.push(`status ${local.status} vs live ${live.status}`);
      if (live.body !== local.body) {
        problems.push(`body differs (local ${local.body.length}B vs live ${live.body.length}B)`);
      }
    } catch (err) {
      problems.push(`live request failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  record("raw-markdown", p, problems.length === 0, problems.join("; ") || `${local.body.length}B markdown`);
}

function firstDiff(a, b) {
  const la = a.split("\n");
  const lb = b.split("\n");
  for (let i = 0; i < Math.max(la.length, lb.length); i += 1) {
    if (la[i] !== lb[i]) {
      return `line ${i + 1}: local ${JSON.stringify((la[i] ?? "").slice(0, 90))} vs live ${JSON.stringify((lb[i] ?? "").slice(0, 90))}`;
    }
  }
  return null;
}

async function compareCorpus(p, mustContain) {
  let local;
  try {
    local = await request(`${LOCAL}${p}`);
  } catch (err) {
    record("corpus", p, false, `local request failed: ${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  const problems = [];
  if (local.status !== 200) problems.push(`local status ${local.status}`);
  for (const needle of mustContain) {
    if (!local.body.includes(needle)) problems.push(`local corpus missing ${JSON.stringify(needle)}`);
  }
  let detail = `${local.body.length}B`;
  if (CHECK_LIVE) {
    try {
      const live = await request(`${LIVE}${p}`);
      if (live.status !== local.status) problems.push(`status ${local.status} vs live ${live.status}`);
      if (live.body !== local.body) {
        const d = firstDiff(local.body, live.body);
        problems.push(`body differs (local ${local.body.length}B vs live ${live.body.length}B) — ${d}`);
      } else {
        detail = `${local.body.length}B, byte-identical to live`;
      }
    } catch (err) {
      problems.push(`live request failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  record("corpus", p, problems.length === 0, problems.join("; ") || detail);
  return local;
}

async function main() {
  const docsDir = path.join(ROOT, "content/docs");
  const docsSlugs = await mdxSlugs(docsDir);
  const seoTitleOverrides = await readDocSeoTitleOverrides(docsDir);
  const blogSlugs = await mdxSlugs(path.join(ROOT, "content/blog"));

  const docPaths = docsSlugs.map((s) => (s.length ? `/docs/${s.join("/")}` : "/docs"));
  const blogPaths = blogSlugs.map((s) => `/blog/${s.join("/")}`);

  // Local sitemap — parse with Python's Expat XML 1.0 + Namespaces parser so
  // duplicate attributes, invalid declarations, non-sitemap namespaces, missing
  // <url> wrappers, empty/self-closing <loc>, undefined entities, and forbidden
  // character references all fail cleanly while valid PIs and <image:loc> pass.
  let localSitemap;
  let parsedSitemapUrls = [];
  let malformedSitemapUrls = [];
  try {
    localSitemap = await request(`${LOCAL}/docs/sitemap.xml`);
    const parsedLocalSitemap = parseSitemapResponse(localSitemap);
    parsedSitemapUrls = parsedLocalSitemap.urls;
    malformedSitemapUrls = [...parsedLocalSitemap.errors];
    if (parsedLocalSitemap.root !== `${SITEMAP_NS} urlset`) {
      malformedSitemapUrls.push(`unexpected root element <${parsedLocalSitemap.root || "none"}>`);
    }
  } catch (err) {
    localSitemap = { status: 0, body: "", rawBody: Buffer.alloc(0) };
    malformedSitemapUrls = [`local sitemap request failed: ${err instanceof Error ? err.message : String(err)}`];
  }
  const localSitemapPaths = new Set(
    parsedSitemapUrls.map((parsed) => parsed.pathname.replace(/\/$/, "") || "/"),
  );

  // Live sitemap, filtered to the prefixes this app serves.
  let liveOwnedPaths = [];
  let liveSitemapErrors = [];
  if (CHECK_LIVE) {
    const liveSitemap = await livePageUrls(`${LIVE}/sitemap.xml`);
    liveOwnedPaths = liveSitemap.urls.map(pathOf).filter(isOwned);
    liveSitemapErrors = liveSitemap.errors;
  }

  const allPages = [...new Set([...docPaths, "/blog", ...blogPaths, ...liveOwnedPaths, ...localSitemapPaths])].sort();

  process.stdout.write(`\nParity: local=${LOCAL} live=${CHECK_LIVE ? LIVE : "(skipped)"}\n`);
  process.stdout.write(`${allPages.length} page URLs under /docs and /blog\n\n`);

  // Record sitemap coverage before page checks so a subsequent page error can
  // never suppress the sitemap verdict.
  {
    const problems = [];
    if (localSitemap.status !== 200) problems.push(`status ${localSitemap.status}`);
    if (malformedSitemapUrls.length) {
      problems.push(`malformed URLs: ${malformedSitemapUrls.slice(0, 5).join(", ")}`);
    }
    const expectedOrigin = resolveDocsSite(SITE_URL_OVERRIDE || process.env.NEXT_PUBLIC_SITE_URL);
    const wrongOrigin = parsedSitemapUrls
      .filter((parsed) => parsed.origin !== expectedOrigin)
      .map((parsed) => parsed.toString());
    if (wrongOrigin.length) problems.push(`wrong origin (${expectedOrigin}): ${wrongOrigin.slice(0, 5).join(", ")}`);
    const expectedDocsPaths = [...new Set(docPaths)].sort();
    const missing = expectedDocsPaths.filter((p) => !localSitemapPaths.has(p));
    if (missing.length) problems.push(`missing ${missing.join(", ")}`);
    const foreign = [...localSitemapPaths].filter((p) => p !== "/docs" && !p.startsWith("/docs/"));
    if (foreign.length) problems.push(`foreign entries ${foreign.join(", ")}`);
    if (CHECK_LIVE) {
      if (liveSitemapErrors.length) {
        problems.push(`live sitemap errors: ${liveSitemapErrors.slice(0, 5).join(", ")}`);
      }
      const liveDocsPaths = liveOwnedPaths.filter((p) => p === "/docs" || p.startsWith("/docs/"));
      const notLive = [...localSitemapPaths].filter((p) => (p === "/docs" || p.startsWith("/docs/")) && !liveDocsPaths.includes(p));
      if (notLive.length) problems.push(`not in live sitemap: ${notLive.join(", ")}`);
    }
    record(
      "sitemap",
      "/docs/sitemap.xml",
      problems.length === 0,
      problems.join("; ") || `${localSitemapPaths.size} URLs on ${expectedOrigin}, covers all ${expectedDocsPaths.length} docs pages`,
    );
  }

  for (const p of allPages) {
    await comparePage(p, seoTitleOverrides);
  }

  // The permanent redirect. Next emits 308 for `permanent: true`; that is what
  // the live site returns today, so 308 is the parity target (not 301).
  {
    const problems = [];
    try {
      const local = await request(`${LOCAL}/docs/agents`, { redirect: "manual" });
      if (local.status !== 308) problems.push(`local status ${local.status} (expected 308)`);
      let localLocPath = null;
      try {
        localLocPath = pathOf(new URL(local.headers.location || "/", LOCAL).toString());
      } catch {
        problems.push(`invalid local location ${local.headers.location}`);
      }
      if (localLocPath !== null && localLocPath !== "/docs/mcp") {
        problems.push(`local location ${local.headers.location}`);
      }
      if (CHECK_LIVE) {
        try {
          const live = await request(`${LIVE}/docs/agents`, { redirect: "manual" });
          if (live.status !== local.status) problems.push(`status ${local.status} vs live ${live.status}`);
          let liveLocPath = null;
          try {
            liveLocPath = pathOf(new URL(live.headers.location || "/", LIVE).toString());
          } catch {
            problems.push(`invalid live location ${live.headers.location}`);
          }
          if (liveLocPath !== null && liveLocPath !== "/docs/mcp") {
            problems.push(`live location ${live.headers.location}`);
          }
        } catch (err) {
          problems.push(`live request failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    } catch (err) {
      problems.push(`local request failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    record("redirect", "/docs/agents", problems.length === 0, problems.join("; ") || "308 -> /docs/mcp");
  }

  // The www canonical-host redirect must fire before route handling and must
  // preserve the full path AND query string.
  {
    const target = "/docs/mcp?x=1&y=2";
    const problems = [];
    let detail = "";
    try {
      const res = await request(`${LOCAL}${target}`, { host: "www.skysay.ai", redirect: "manual" });
      if (res.status !== 301) problems.push(`status ${res.status} (expected 301)`);
      if (res.headers.location !== `https://skysay.ai${target}`) {
        problems.push(`location ${res.headers.location} (expected https://skysay.ai${target})`);
      }
      detail = `301 -> ${res.headers.location}`;
    } catch (err) {
      problems.push(`local request failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    record("www-canonical", target, problems.length === 0, problems.join("; ") || detail);
  }

  // Per-page raw markdown, both corpora.
  for (const p of docPaths) {
    await compareRaw(`${p}.md`);
  }
  for (const p of blogPaths) {
    await compareRaw(`${p}.md`);
  }

  // llms.txt / llms-full.txt. /llms-full.txt must carry BOTH corpora.
  await compareCorpus("/llms.txt", ["## Docs", "## Blog"]);
  const full = await compareCorpus("/llms-full.txt", ["# Documentation", "# Blog"]);
  {
    if (!full) {
      record("corpus-coverage", "/llms-full.txt", false, "local /llms-full.txt request failed");
    } else {
      const missing = [...docPaths, ...blogPaths].filter((p) => !full.body.includes(`URL: ${p}\n`));
      record(
        "corpus-coverage",
        "/llms-full.txt",
        missing.length === 0,
        missing.length ? `missing ${missing.join(", ")}` : `all ${docPaths.length} docs + ${blogPaths.length} blog pages present`,
      );
    }
  }

  // Search.
  {
    const problems = [];
    let hits = [];
    try {
      const local = await request(`${LOCAL}/api/search?query=webhook`);
      try {
        hits = JSON.parse(local.body);
      } catch {
        /* handled below */
      }
      if (local.status !== 200) problems.push(`local status ${local.status}`);
      if (!Array.isArray(hits) || hits.length === 0) problems.push("local returned no results for 'webhook'");
      if (CHECK_LIVE) {
        try {
          const live = await request(`${LIVE}/api/search?query=webhook`);
          let liveHits = [];
          try {
            liveHits = JSON.parse(live.body);
          } catch {
            /* handled below */
          }
          if (!Array.isArray(liveHits) || liveHits.length === 0) problems.push("live returned no results");
          else if (Array.isArray(hits) && hits.length !== liveHits.length) {
            problems.push(`${hits.length} results vs live ${liveHits.length}`);
          }
        } catch (err) {
          problems.push(`live request failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    } catch (err) {
      problems.push(`local request failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    record("search", "/api/search?query=webhook", problems.length === 0, problems.join("; ") || `${hits.length} results`);
  }

  const failed = results.filter((r) => !r.ok);
  process.stdout.write(`\n${results.length - failed.length}/${results.length} checks passed\n`);
  if (failed.length) {
    process.stdout.write(`\nFailures:\n`);
    for (const f of failed) process.stdout.write(`  ${f.check} ${f.target}: ${f.detail}\n`);
  }
  if (JSON_OUT) {
    await writeFile(JSON_OUT, JSON.stringify({ local: LOCAL, live: CHECK_LIVE ? LIVE : null, results }, null, 2));
    process.stdout.write(`\nwrote ${JSON_OUT}\n`);
  }
  process.exitCode = failed.length ? 1 : 0;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 2;
});
