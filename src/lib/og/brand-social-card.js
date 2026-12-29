// Canonical Skysay social preview card renderer (1200x630 Daylight Studio +
// 7B-4 Winged Flock Voice Orb).
//
// Owned by skysay/skysay and synced byte-for-byte into skysay-docs and
// skysay-blog via scripts/brand/sync-social-card-kit.py (verified by SHA-256
// against social-card-manifest.json in each repository's test suite).
//
// Plain ES module (React.createElement, no JSX transform) so Next.js routes,
// Node's test runner, and Vitest all exercise the exact same renderer.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";

const h = React.createElement;
const HERE = path.dirname(fileURLToPath(import.meta.url));

export const BRAND_SOCIAL_CARD_REV = "v3";
export const BRAND_SOCIAL_CARD_SIZE = { width: 1200, height: 630 };
export const BRAND_SOCIAL_DOMAIN = "skysay.ai";

export const BRAND_SOCIAL_THEMES = {
  light: {
    id: "light",
    orbFile: "voice-orb-light.png",
    background: "linear-gradient(135deg, #ffffff 0%, #f1f7ff 58%, #fff7ea 100%)",
    washPrimary: "radial-gradient(circle, rgba(31, 107, 214, 0.11) 0%, rgba(31, 107, 214, 0) 70%)",
    washSecondary: "radial-gradient(circle, rgba(255, 181, 71, 0.25) 0%, rgba(255, 181, 71, 0) 68%)",
    lockupIcon: "#1F6BD6",
    lockupText: "#0B1528",
    eyebrowColor: "#1F6BD6",
    headlineColor: "#0B1528",
    subtitleColor: "#475569",
    domainColor: "#64748B",
    ctaBackground: "linear-gradient(135deg, #1F6BD6 0%, #154DA8 100%)",
    ctaColor: "#FFFFFF",
    ctaShadow: "0 14px 32px rgba(31, 107, 214, 0.28)",
  },
  dark: {
    id: "dark",
    orbFile: "voice-orb-dark.png",
    background: "linear-gradient(135deg, #071022 0%, #0d1c38 58%, #0a1428 100%)",
    washPrimary: "radial-gradient(circle, rgba(56, 139, 253, 0.24) 0%, rgba(56, 139, 253, 0) 70%)",
    washSecondary: "radial-gradient(circle, rgba(255, 181, 71, 0.22) 0%, rgba(255, 181, 71, 0) 68%)",
    lockupIcon: "#FFFFFF",
    lockupText: "#FFFFFF",
    eyebrowColor: "#7CC4FA",
    headlineColor: "#FFFFFF",
    subtitleColor: "#B7C9E2",
    domainColor: "rgba(255, 255, 255, 0.72)",
    ctaBackground: "#FFFFFF",
    ctaColor: "#0B1528",
    ctaShadow: "0 14px 32px rgba(0, 0, 0, 0.34)",
  },
  blue: {
    id: "blue",
    orbFile: "voice-orb-blue.png",
    background: "linear-gradient(135deg, #1F6BD6 0%, #154DA8 100%)",
    washPrimary: "radial-gradient(circle, rgba(124, 196, 250, 0.36) 0%, rgba(124, 196, 250, 0) 70%)",
    washSecondary: "radial-gradient(circle, rgba(255, 181, 71, 0.28) 0%, rgba(255, 181, 71, 0) 68%)",
    lockupIcon: "#FFFFFF",
    lockupText: "#FFFFFF",
    eyebrowColor: "rgba(255, 255, 255, 0.88)",
    headlineColor: "#FFFFFF",
    subtitleColor: "#E6F2FF",
    domainColor: "rgba(255, 255, 255, 0.84)",
    ctaBackground: "#FFFFFF",
    ctaColor: "#154DA8",
    ctaShadow: "0 14px 32px rgba(10, 32, 82, 0.28)",
  },
};

const CORE_FONT_SPECS = [
  { name: "Hanken Grotesk", file: "hanken-grotesk-latin-500.ttf", weight: 500, style: "normal", required: true },
  { name: "Hanken Grotesk", file: "hanken-grotesk-latin-800.ttf", weight: 800, style: "normal", required: true },
  { name: "Hanken Grotesk Ext", file: "hanken-grotesk-latin-ext-500.ttf", weight: 500, style: "normal", required: true },
  { name: "Hanken Grotesk Ext", file: "hanken-grotesk-latin-ext-800.ttf", weight: 800, style: "normal", required: true },
  { name: "IBM Plex Mono", file: "ibm-plex-mono-latin-500.woff", weight: 500, style: "normal", required: true },
  { name: "Geist Cyrillic", file: "geist-cyrillic-500.ttf", weight: 500, style: "normal", required: false },
  { name: "Geist Cyrillic", file: "geist-cyrillic-800.ttf", weight: 800, style: "normal", required: false },
  { name: "Noto Sans Arabic", file: "noto-sans-arabic-500.ttf", weight: 500, style: "normal", required: false },
  { name: "Noto Sans Arabic", file: "noto-sans-arabic-700.ttf", weight: 700, style: "normal", required: false },
];

const SANS_STACK = '"Hanken Grotesk", "Hanken Grotesk Ext", "Geist Cyrillic", "Noto Sans Arabic"';
const MONO_STACK = '"IBM Plex Mono"';

const cachedFontsByKey = new Map();
const cachedOrbsByKey = new Map();

function findFirstExisting(candidates) {
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(/*turbopackIgnore: true*/ candidate)) return candidate;
  }
  return null;
}

export function loadBrandOgFonts({ fontsDir = "", requireAll = false } = {}) {
  const key = `${fontsDir}|${requireAll ? "all" : "core"}`;
  if (cachedFontsByKey.has(key)) return cachedFontsByKey.get(key);
  const cwd = process.cwd();
  const fonts = [];
  for (const spec of CORE_FONT_SPECS) {
    const candidates = [
      fontsDir ? path.join(/*turbopackIgnore: true*/ fontsDir, spec.file) : "",
      path.join(/*turbopackIgnore: true*/ HERE, "fonts", spec.file),
      path.join(/*turbopackIgnore: true*/ cwd, "src", "lib", "og", "fonts", spec.file),
      path.join(/*turbopackIgnore: true*/ cwd, "frontend", "src", "lib", "og", "fonts", spec.file),
    ].filter(Boolean);
    const found = findFirstExisting(candidates);
    if (!found) {
      if (spec.required || requireAll) {
        throw new Error(`Missing OG font ${spec.file}; checked: ${candidates.join(", ")}`);
      }
      continue;
    }
    fonts.push({
      name: spec.name,
      data: fs.readFileSync(/*turbopackIgnore: true*/ found),
      weight: spec.weight,
      style: spec.style,
    });
  }
  cachedFontsByKey.set(key, fonts);
  return fonts;
}

export function loadBrandOrbDataUri(themeId = "light", { orbPath = "" } = {}) {
  const theme = BRAND_SOCIAL_THEMES[themeId] || BRAND_SOCIAL_THEMES.light;
  const key = `${theme.id}|${orbPath}`;
  if (cachedOrbsByKey.has(key)) return cachedOrbsByKey.get(key);
  const cwd = process.cwd();
  const candidates = [
    orbPath,
    path.join(/*turbopackIgnore: true*/ HERE, theme.orbFile),
    path.join(/*turbopackIgnore: true*/ cwd, "src", "lib", "og", theme.orbFile),
    path.join(/*turbopackIgnore: true*/ cwd, "public", "brand", "social", theme.orbFile),
    path.join(/*turbopackIgnore: true*/ cwd, "frontend", "public", "brand", "social", theme.orbFile),
    path.resolve(/*turbopackIgnore: true*/ HERE, "../../../public/brand/social", theme.orbFile),
  ].filter(Boolean);
  const found = findFirstExisting(candidates);
  if (!found) {
    throw new Error(`Missing Voice Orb asset ${theme.orbFile}; checked: ${candidates.join(", ")}`);
  }
  const uri = `data:image/png;base64,${fs.readFileSync(/*turbopackIgnore: true*/ found).toString("base64")}`;
  cachedOrbsByKey.set(key, uri);
  return uri;
}

export function brandHasRtlScript(text) {
  return /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(String(text || ""));
}

export function brandHeadlineFontSize(text) {
  const len = String(text || "").length;
  if (len <= 24) return 68;
  if (len <= 38) return 58;
  if (len <= 58) return 48;
  return 42;
}

function clipText(value, maxLength) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  if (text.length <= maxLength) return text;
  const slice = text.slice(0, maxLength - 1);
  const lastSpace = slice.lastIndexOf(" ");
  const boundary = lastSpace >= Math.floor(maxLength * 0.6) ? slice.slice(0, lastSpace) : slice;
  return `${boundary.replace(/[,;:\s]+$/, "")}…`;
}

function clipSubtitle(value, maxLength) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  if (text.length <= maxLength) return text;
  const slice = text.slice(0, maxLength);
  const sentenceEnd = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("! "), slice.lastIndexOf("? "));
  if (sentenceEnd >= Math.floor(maxLength * 0.45)) {
    return slice.slice(0, sentenceEnd + 1).trim();
  }
  return clipText(text, maxLength);
}

function skysayLockupSvg({ iconColor, textColor, height = 42 }) {
  const width = Math.round((height * 1053) / 310);
  return h(
    "svg",
    { height, viewBox: "0 0 1053 310", width, xmlns: "http://www.w3.org/2000/svg" },
    h(
      "g",
      { transform: "translate(10 16) scale(0.967741935483871)" },
      h("path", {
        d: "M83 65 C91 27 121 0 155 0 C190 0 218 25 227 60 C272 57 310 92 310 137 C310 173 286 201 251 211 L251 268 Q251 280 241 275 L187 245 H130 C106 245 88 235 78 220 C32 221 0 191 0 145 C0 101 36 62 83 65 Z M63.0 115 A12.0 12.0 0 0 1 75 127.0 V151.0 A12.0 12.0 0 0 1 63.0 163 A12.0 12.0 0 0 1 51 151.0 V127.0 A12.0 12.0 0 0 1 63.0 115 Z M109.0 94 A12.0 12.0 0 0 1 121 106.0 V172.0 A12.0 12.0 0 0 1 109.0 184 A12.0 12.0 0 0 1 97 172.0 V106.0 A12.0 12.0 0 0 1 109.0 94 Z M155.0 71 A12.0 12.0 0 0 1 167 83.0 V195.0 A12.0 12.0 0 0 1 155.0 207 A12.0 12.0 0 0 1 143 195.0 V83.0 A12.0 12.0 0 0 1 155.0 71 Z M201.0 94 A12.0 12.0 0 0 1 213 106.0 V172.0 A12.0 12.0 0 0 1 201.0 184 A12.0 12.0 0 0 1 189 172.0 V106.0 A12.0 12.0 0 0 1 201.0 94 Z M247.0 115 A12.0 12.0 0 0 1 259 127.0 V151.0 A12.0 12.0 0 0 1 247.0 163 A12.0 12.0 0 0 1 235 151.0 V127.0 A12.0 12.0 0 0 1 247.0 115 Z",
        fill: iconColor,
        fillRule: "evenodd",
      }),
    ),
    h(
      "g",
      { fill: textColor, transform: "translate(338 222) scale(0.218 -0.218)" },
      h("path", { d: "M297 -13Q186 -13 114.5 45.0Q43 103 28 199L154 230Q165 166 204.5 134.0Q244 102 302 102Q333 102 357.5 112.5Q382 123 396.5 143.5Q411 164 411 192Q411 218 396.0 237.0Q381 256 350.5 272.0Q320 288 274 305Q208 331 163.5 360.5Q119 390 97.0 429.0Q75 468 75 521Q75 577 102.5 620.0Q130 663 179.5 688.0Q229 713 295 713Q365 713 419.5 680.5Q474 648 507 584L404 521Q383 559 354.5 578.5Q326 598 291 598Q266 598 246.5 588.5Q227 579 215.5 562.5Q204 546 204 524Q204 501 217.5 483.0Q231 465 261.5 448.5Q292 432 341 414Q406 390 449.5 361.0Q493 332 516.0 293.5Q539 255 539 200Q539 138 508.5 89.5Q478 41 424.0 14.0Q370 -13 297 -13Z" }),
      h("path", { d: "M395 0 252 225 175 139V294L364 493H522L343 309L543 0ZM61 0V697H186V0Z", transform: "translate(575 0)" }),
      h("path", { d: "M101 -204 201 38 15 493H151L267 162L385 493H519L236 -204Z", transform: "translate(1135 0)" }),
      h("path", { d: "M232 -10Q177 -10 136.0 6.0Q95 22 66.5 46.0Q38 70 21 92L106 166Q123 138 154.5 114.5Q186 91 233 91Q270 91 290.5 105.5Q311 120 311 142Q311 160 298.0 171.5Q285 183 263.0 190.5Q241 198 214 205Q186 213 156.0 223.0Q126 233 101.0 249.5Q76 266 60.5 292.0Q45 318 45 357Q45 422 96.0 462.5Q147 503 231 503Q290 503 338.0 479.5Q386 456 414 412L337 351Q319 380 289.5 394.5Q260 409 227 409Q198 409 179.5 398.0Q161 387 161 368Q161 355 169.5 346.0Q178 337 197.5 330.5Q217 324 249 316Q279 309 311.0 299.0Q343 289 371.0 272.0Q399 255 416.0 227.0Q433 199 433 156Q433 107 408.0 69.5Q383 32 338.0 11.0Q293 -10 232 -10Z", transform: "translate(1670 0)" }),
      h("path", { d: "M377 0 367 74V311Q367 355 339.5 376.5Q312 398 265 398Q226 398 185.5 382.5Q145 367 114 339L51 424Q103 466 157.5 484.5Q212 503 275 503Q377 503 434.0 452.0Q491 401 491 311V0ZM228 -10Q174 -10 131.5 10.0Q89 30 64.5 67.0Q40 104 40 152Q40 195 57.5 225.5Q75 256 104 272Q129 287 159.5 293.0Q190 299 225 299H378V207H243Q227 207 211.5 204.5Q196 202 185 193Q175 186 170.0 175.5Q165 165 165 152Q165 124 187.0 107.0Q209 90 246 90Q279 90 306.5 104.5Q334 119 350.5 144.5Q367 170 367 203L400 137Q387 85 360.5 52.5Q334 20 300.0 5.0Q266 -10 228 -10Z", transform: "translate(2142 0)" }),
      h("path", { d: "M101 -204 201 38 15 493H151L267 162L385 493H519L236 -204Z", transform: "translate(2688 0)" }),
    ),
  );
}

function micIcon(color) {
  return h(
    "svg",
    { fill: "none", height: "23", stroke: color, strokeLinecap: "round", strokeLinejoin: "round", strokeWidth: "2.3", viewBox: "0 0 24 24", width: "23" },
    h("rect", { height: "11", rx: "3", width: "6", x: "9", y: "2" }),
    h("path", { d: "M5 10a7 7 0 0 0 14 0" }),
    h("line", { x1: "12", x2: "12", y1: "17", y2: "21" }),
    h("line", { x1: "8", x2: "16", y1: "21", y2: "21" }),
  );
}

function playIcon(color) {
  return h(
    "svg",
    { fill: color, height: "22", viewBox: "0 0 24 24", width: "22" },
    h("path", { d: "M8 5.14v14l11-7-11-7z" }),
  );
}

function arrowUpRightIcon(color) {
  return h(
    "svg",
    { fill: "none", height: "22", stroke: color, strokeLinecap: "round", strokeLinejoin: "round", strokeWidth: "2.3", viewBox: "0 0 24 24", width: "22" },
    h("path", { d: "M7 17L17 7" }),
    h("path", { d: "M7 7h10v10" }),
  );
}

function renderDirectionalText(text, isRtl) {
  if (!isRtl) return text;
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((word, idx) => h("span", { key: idx, style: { maxWidth: "100%", wordBreak: "break-word" } }, word));
}

export function buildBrandSocialCardElement({
  eyebrow = "",
  headline = "Skysay",
  subtitle = "",
  cta = null,
  footer = BRAND_SOCIAL_DOMAIN,
  themeId = "light",
  orbPath = "",
} = {}) {
  const theme = BRAND_SOCIAL_THEMES[themeId] || BRAND_SOCIAL_THEMES.light;
  const orbUri = loadBrandOrbDataUri(theme.id, { orbPath });
  const cleanEyebrow = clipText(eyebrow, 54);
  const cleanHeadline = clipText(headline, 96) || "Skysay";
  const cleanSubtitle = clipSubtitle(subtitle, 140);
  const cleanFooter = clipText(footer, 48) || BRAND_SOCIAL_DOMAIN;

  const titleSize = brandHeadlineFontSize(cleanHeadline);
  const headlineRtl = brandHasRtlScript(cleanHeadline);
  const subtitleRtl = brandHasRtlScript(cleanSubtitle);
  const titleWeight = headlineRtl ? 700 : 800;

  let ctaNode = null;
  if (cta && cta.label) {
    const ctaSurfaceStyle = theme.ctaBackground.startsWith("linear-gradient")
      ? { backgroundImage: theme.ctaBackground }
      : { backgroundColor: theme.ctaBackground };
    const ctaIcon = cta.iconKind === "live"
      ? micIcon(theme.ctaColor)
      : cta.iconKind === "recordings"
        ? playIcon(theme.ctaColor)
        : arrowUpRightIcon(theme.ctaColor);
    ctaNode = h(
      "div",
      { style: { marginTop: 34, display: "flex" } },
      h(
        "div",
        {
          style: {
            display: "flex",
            alignItems: "center",
            gap: 14,
            ...ctaSurfaceStyle,
            color: theme.ctaColor,
            fontSize: 23,
            fontWeight: 800,
            paddingTop: 18,
            paddingBottom: 18,
            paddingLeft: 32,
            paddingRight: 32,
            borderRadius: 9999,
            boxShadow: theme.ctaShadow,
          },
        },
        ctaIcon,
        h("span", null, cta.label),
      ),
    );
  }

  return h(
    "div",
    {
      style: {
        width: BRAND_SOCIAL_CARD_SIZE.width,
        height: BRAND_SOCIAL_CARD_SIZE.height,
        display: "flex",
        position: "relative",
        overflow: "hidden",
        backgroundImage: theme.background,
        fontFamily: SANS_STACK,
      },
    },
    h("div", {
      style: {
        position: "absolute",
        width: 600,
        height: 600,
        left: -190,
        top: -230,
        borderRadius: 9999,
        backgroundImage: theme.washPrimary,
      },
    }),
    h("div", {
      style: {
        position: "absolute",
        width: 560,
        height: 560,
        right: 10,
        bottom: -160,
        borderRadius: 9999,
        backgroundImage: theme.washSecondary,
      },
    }),
    // Left editorial column: top-right stays open air; bottom-left keeps 96px
    // clear so X's link title badge never collides with card copy.
    h(
      "div",
      {
        style: {
          position: "relative",
          display: "flex",
          flexDirection: "column",
          width: 688,
          height: 630,
          paddingTop: 62,
          paddingBottom: 96,
          paddingLeft: 76,
          paddingRight: 20,
          overflow: "hidden",
        },
      },
      ...[
        h(
          "div",
          { style: { display: "flex", alignItems: "center" } },
          skysayLockupSvg({ height: 42, iconColor: theme.lockupIcon, textColor: theme.lockupText }),
        ),
        cleanEyebrow
          ? h(
              "div",
              {
                style: {
                  marginTop: 40,
                  display: "flex",
                  fontFamily: MONO_STACK,
                  fontSize: 16,
                  fontWeight: 500,
                  letterSpacing: "0.14em",
                  textTransform: "uppercase",
                  color: theme.eyebrowColor,
                  maxWidth: 590,
                  maxHeight: 28,
                  overflow: "hidden",
                },
              },
              cleanEyebrow,
            )
          : null,
        h(
          "div",
          {
            style: {
              marginTop: cleanEyebrow ? 18 : 46,
              display: "flex",
              flexDirection: headlineRtl ? "row-reverse" : "row",
              flexWrap: "wrap",
              columnGap: headlineRtl ? 14 : 0,
              fontSize: titleSize,
              fontWeight: titleWeight,
              lineHeight: 1.06,
              letterSpacing: headlineRtl ? "0em" : "-0.03em",
              color: theme.headlineColor,
              width: "100%",
              maxWidth: 590,
              maxHeight: ctaNode ? 196 : 214,
              overflow: "hidden",
              wordBreak: "break-word",
              overflowWrap: "break-word",
              justifyContent: "flex-start",
            },
          },
          renderDirectionalText(cleanHeadline, headlineRtl),
        ),
        cleanSubtitle
          ? h(
              "div",
              {
                style: {
                  marginTop: 20,
                  display: "flex",
                  flexDirection: subtitleRtl ? "row-reverse" : "row",
                  flexWrap: "wrap",
                  columnGap: subtitleRtl ? 8 : 0,
                  fontSize: 24,
                  fontWeight: 500,
                  lineHeight: 1.4,
                  color: theme.subtitleColor,
                  width: "100%",
                  maxWidth: 560,
                  maxHeight: 112,
                  overflow: "hidden",
                  wordBreak: "break-word",
                  overflowWrap: "break-word",
                },
              },
              renderDirectionalText(cleanSubtitle, subtitleRtl),
            )
          : null,
        ctaNode,
      ].filter(Boolean),
    ),
    // Pre-rendered 2x 7B-4 Winged Flock Voice Orb PNG
    h(
      "div",
      {
        style: {
          position: "absolute",
          right: 42,
          top: 66,
          width: 510,
          height: 510,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        },
      },
      h("img", { alt: "", height: 510, src: orbUri, width: 510 }),
    ),
    h(
      "div",
      {
        style: {
          position: "absolute",
          right: 68,
          bottom: 32,
          display: "flex",
          fontFamily: MONO_STACK,
          fontSize: 18,
          fontWeight: 500,
          color: theme.domainColor,
          letterSpacing: "0.02em",
        },
      },
      cleanFooter,
    ),
  );
}
