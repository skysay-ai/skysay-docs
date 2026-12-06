// Unified consent-aware PostHog + GA4 client for skysay-docs.
//
// Shares the exact same consent key (`skysay_cookie_consent`), accepted state
// (`granted-visible-replay`), PostHog project, and GA4 property as the main
// skysay.ai app so cross-surface visitor journeys stay continuous while every
// docs page is segmented under `site_surface: "docs"` / GA4 `content_group: "docs"`
// and `docs_section`.
//
// Plain JS (no JSX) so Node's built-in test runner can import and verify it
// directly without a bundler.

import metaJson from "../../content/docs/meta.json" with { type: "json" };
import { docsSlugToUrl, parseDocsSections } from "./docs-sections.js";
import {
  PRODUCTION_ANALYTICS_HOSTS,
  PRODUCTION_GA_ID,
  PRODUCTION_POSTHOG_HOST,
  PRODUCTION_POSTHOG_KEY,
} from "./public-analytics-config.js";

export const ANALYTICS_CONSENT_STORAGE_KEY = "skysay_cookie_consent";
export const ANALYTICS_CONSENT_EVENT = "skysay:analytics-consent";
export const OPEN_COOKIE_SETTINGS_EVENT = "skysay:open-cookie-settings";
export const ANALYTICS_GRANTED = "granted-visible-replay";
export const ANALYTICS_DENIED = "denied";
export const POSTHOG_COOKIELESS_DISTINCT_ID = "$posthog_cookieless";
export const POSTHOG_STORAGE_PREFIXES = ["ph_", "__ph_opt_in_out_"];

const POSTHOG_KEY_RE = /^[A-Za-z0-9_-]{8,128}$/;
const GA_ID_RE = /^G-[A-Z0-9]{4,32}$/;
const CHANNEL_TAGS = ["utm_source", "utm_medium"];
const SECRET_RE = /(?:^|[^A-Za-z0-9_-])(?:sky|skygw|tai|tapi|tgw|whsec)_[A-Za-z0-9_-]{8,}/i;
const BOT_RE =
  /bot|crawl|spider|slurp|facebookexternalhit|embedly|skypeuripreview|bingpreview|twitterbot|slackbot|linkedinbot|telegrambot|whatsapp|discordbot/i;

// NEXT_PUBLIC_* vars are inlined statically at build time by Next.js.
const ENV_POSTHOG_KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY || "";
const ENV_POSTHOG_HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST || "";
const ENV_GA_ID = process.env.NEXT_PUBLIC_GA_ID || "";

function slugifySection(title) {
  return String(title || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function buildDocsSectionMap(pages = metaJson.pages) {
  const map = new Map();
  for (const section of parseDocsSections(pages)) {
    const sectionKey = slugifySection(section.title) || "docs";
    for (const slug of section.slugs) {
      map.set(docsSlugToUrl(slug), sectionKey);
    }
  }
  return map;
}

const DEFAULT_DOCS_SECTION_MAP = buildDocsSectionMap();

export function normalizePathname(input) {
  if (typeof input !== "string") return "/";
  const trimmed = input.trim();
  if (!trimmed) return "/";
  let pathname = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      pathname = new URL(trimmed).pathname;
    } catch {
      return "/";
    }
  } else {
    pathname = trimmed.split(/[?#]/, 1)[0];
  }
  if (!pathname.startsWith("/")) pathname = `/${pathname}`;
  const collapsed = pathname.replace(/\/{2,}/g, "/");
  return collapsed.length > 1 && collapsed.endsWith("/") ? collapsed.slice(0, -1) : collapsed;
}

export function docsSurfaceMetadata(pathname, sectionMap = DEFAULT_DOCS_SECTION_MAP) {
  const path = normalizePathname(pathname);
  const lower = path.toLowerCase();
  if (lower === "/blog" || lower.startsWith("/blog/")) {
    return { site_surface: "blog", pathname: path };
  }
  const docs_section = sectionMap.get(path) || "docs";
  return { site_surface: "docs", docs_section, pathname: path };
}

function normalizeOrigin(raw) {
  if (typeof raw !== "string" || !raw.trim()) return "";
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.origin;
    }
  } catch {
    // ignore malformed host
  }
  return "";
}

// Explicit NEXT_PUBLIC_* env vars always win (used by local E2E and custom
// builds). When unset, production hostnames (`skysay.ai`, `www.skysay.ai`)
// use Skysay's public browser analytics IDs while localhost stays silent.
export function resolveAnalyticsConfig(
  hostname = "",
  env = {
    posthogKey: ENV_POSTHOG_KEY,
    posthogHost: ENV_POSTHOG_HOST,
    gaId: ENV_GA_ID,
  },
) {
  const envKey = POSTHOG_KEY_RE.test(String(env?.posthogKey || "").trim())
    ? String(env.posthogKey).trim()
    : "";
  const envHost = normalizeOrigin(env?.posthogHost || "");
  const envGaId = GA_ID_RE.test(String(env?.gaId || "").trim()) ? String(env.gaId).trim() : "";

  if (envKey || envGaId) {
    return {
      enabled: true,
      posthogKey: envKey,
      posthogHost: envKey ? envHost || "https://eu.i.posthog.com" : "",
      gaId: envGaId,
    };
  }

  const normalizedHost = String(hostname || "").trim().toLowerCase();
  if (PRODUCTION_ANALYTICS_HOSTS.has(normalizedHost)) {
    return {
      enabled: true,
      posthogKey: PRODUCTION_POSTHOG_KEY,
      posthogHost: PRODUCTION_POSTHOG_HOST,
      gaId: PRODUCTION_GA_ID,
    };
  }

  return { enabled: false, posthogKey: "", posthogHost: "", gaId: "" };
}

export function storedAnalyticsConsent(storage) {
  try {
    const value = storage?.getItem(ANALYTICS_CONSENT_STORAGE_KEY);
    return value === ANALYTICS_GRANTED || value === ANALYTICS_DENIED ? value : null;
  } catch {
    return null;
  }
}

export function persistAnalyticsConsent(storage, value) {
  if (value !== ANALYTICS_GRANTED && value !== ANALYTICS_DENIED) return false;
  try {
    storage?.setItem(ANALYTICS_CONSENT_STORAGE_KEY, value);
    return true;
  } catch {
    return false;
  }
}

export function cleanChannelTag(raw) {
  if (typeof raw !== "string") return null;
  const value = raw.trim().replace(/\s+/g, " ");
  if (!value || value.length > 120) return null;
  if (value.includes("@") || SECRET_RE.test(value)) return null;
  const normalized = value.normalize("NFKC");
  let digits = 0;
  for (let i = 0; i < normalized.length; i += 1) {
    const code = normalized.charCodeAt(i);
    if ((code >= 48 && code <= 57) || (code >= 0x0660 && code <= 0x0669) || (code >= 0x06f0 && code <= 0x06f9)) {
      digits += 1;
    }
  }
  if (digits >= 7) return null;
  return value;
}

export function pathOnlyUrl(raw, fallbackOrigin = "https://skysay.ai") {
  if (typeof raw !== "string" || !raw) return raw;
  try {
    const parsed = new URL(raw, fallbackOrigin);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return `${parsed.origin}${parsed.pathname}`;
    }
  } catch {
    // fall through
  }
  return raw.split(/[?#]/, 1)[0];
}

export function cookielessUrlAndTags(href) {
  try {
    const parsed = new URL(href);
    const kept = new URLSearchParams();
    const tags = {};
    for (const key of CHANNEL_TAGS) {
      const cleaned = cleanChannelTag(parsed.searchParams.get(key));
      if (cleaned) {
        kept.set(key, cleaned);
        tags[key] = cleaned;
      }
    }
    const query = kept.toString();
    return {
      url: `${parsed.origin}${parsed.pathname}${query ? `?${query}` : ""}`,
      pathname: parsed.pathname,
      host: parsed.host,
      tags,
    };
  } catch {
    return { url: "", pathname: "/", host: "", tags: {} };
  }
}

export function cookielessReferrer(referrer) {
  const ref = String(referrer || "").trim();
  if (!ref) return "$direct";
  return normalizeOrigin(ref) || "$direct";
}

function parentDomains(hostname) {
  const clean = String(hostname || "").trim().toLowerCase();
  const labels = clean.split(".").filter(Boolean);
  if (labels.length < 2 || /^\d+(?:\.\d+){3}$/.test(clean)) return [];
  const domains = [];
  for (let i = 0; i <= labels.length - 2; i += 1) {
    domains.push(`.${labels.slice(i).join(".")}`);
  }
  return domains;
}

function clearCookiesByPredicate(doc, predicate) {
  try {
    if (!doc?.cookie) return;
    const domains = parentDomains(doc.location?.hostname || "");
    for (const entry of doc.cookie.split(";")) {
      const name = entry.split("=", 1)[0]?.trim();
      if (!name || !predicate(name)) continue;
      doc.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax`;
      for (const domain of domains) {
        doc.cookie = `${name}=; Max-Age=0; Path=/; Domain=${domain}; SameSite=Lax`;
      }
    }
  } catch {
    // ignore cookie errors
  }
}

export function clearPostHogStorage(win = globalThis.window) {
  for (const name of ["localStorage", "sessionStorage"]) {
    try {
      const storage = win?.[name];
      if (!storage) continue;
      const keys = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key) keys.push(key);
      }
      for (const key of keys) {
        if (POSTHOG_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix))) {
          storage.removeItem(key);
        }
      }
    } catch {
      // ignore blocked storage
    }
  }
  clearCookiesByPredicate(win?.document, (name) =>
    POSTHOG_STORAGE_PREFIXES.some((prefix) => name.startsWith(prefix)),
  );
}

export function clearGoogleAnalyticsCookies(doc = globalThis.document) {
  clearCookiesByPredicate(doc, (name) => name === "_ga" || name.startsWith("_ga_"));
}

export function isCrawler(nav) {
  try {
    return BOT_RE.test(String(nav?.userAgent || ""));
  } catch {
    return false;
  }
}

function ensureGtag(win) {
  win.dataLayer = win.dataLayer || [];
  if (typeof win.gtag !== "function") {
    win.gtag = function gtag() {
      win.dataLayer.push(arguments);
    };
  }
  return win.gtag;
}

export function applyGoogleConsent(value, win = globalThis.window) {
  if (typeof win?.gtag !== "function") return;
  const choice = value === ANALYTICS_GRANTED ? "granted" : "denied";
  try {
    win.gtag("consent", "update", {
      ad_storage: "denied",
      analytics_storage: choice,
      ad_user_data: "denied",
      ad_personalization: "denied",
      functionality_storage: "denied",
      personalization_storage: "denied",
      security_storage: "granted",
    });
  } catch {
    // ignore
  }
}

// Stateful browser controller so the React component stays thin and every
// transition (cookieless -> consented -> SPA route -> withdrawal) is unit-tested.
export function createDocsAnalyticsController({ win = globalThis.window, config, sectionMap = DEFAULT_DOCS_SECTION_MAP } = {}) {
  const doc = win?.document;
  let mode = "idle";
  let posthogLoaded = false;
  let posthogLoading = false;
  let gaLoaded = false;
  let lastPosthogPath = "";
  let lastGaPath = "";
  let currentMeta = docsSurfaceMetadata(win?.location?.pathname || "/docs", sectionMap);

  const isEnabled = Boolean(config?.enabled && win && doc && !isCrawler(win.navigator));

  function hasConsent() {
    return storedAnalyticsConsent(win?.localStorage) === ANALYTICS_GRANTED;
  }

  function buildCookielessPayload(eventName, extraProps = {}) {
    const info = cookielessUrlAndTags(win.location.href);
    const properties = {
      token: config.posthogKey,
      distinct_id: POSTHOG_COOKIELESS_DISTINCT_ID,
      $cookieless_mode: true,
      $current_url: info.url,
      $pathname: info.pathname,
      $host: info.host,
      $referrer: cookielessReferrer(doc.referrer),
      site_surface: currentMeta.site_surface,
      ...(currentMeta.docs_section ? { docs_section: currentMeta.docs_section } : {}),
      ...info.tags,
      ...extraProps,
    };
    return {
      api_key: config.posthogKey,
      event: eventName,
      distinct_id: POSTHOG_COOKIELESS_DISTINCT_ID,
      timestamp: new Date().toISOString(),
      properties,
    };
  }

  function sendCookieless(eventName, extraProps = {}, useBeacon = false) {
    if (!isEnabled || !config.posthogKey || !config.posthogHost) return;
    const endpoint = `${config.posthogHost}/e/`;
    const body = JSON.stringify(buildCookielessPayload(eventName, extraProps));
    try {
      if (useBeacon && typeof win.navigator?.sendBeacon === "function") {
        const payload = typeof Blob === "function" ? new Blob([body], { type: "text/plain" }) : body;
        if (win.navigator.sendBeacon(endpoint, payload)) return;
      }
      if (typeof win.fetch === "function") {
        const req = win.fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
          keepalive: true,
          credentials: "omit",
        });
        if (req && typeof req.catch === "function") req.catch(() => {});
      }
    } catch {
      // Analytics must never interrupt docs navigation.
    }
  }

  function sendGaPageView(meta) {
    if (!isEnabled || !config.gaId || !hasConsent()) return;
    if (lastGaPath === meta.pathname) return;
    const gtag = ensureGtag(win);
    lastGaPath = meta.pathname;
    try {
      gtag("set", { content_group: meta.site_surface });
      gtag("event", "page_view", {
        send_to: config.gaId,
        page_location: pathOnlyUrl(win.location.href, win.location.origin),
        page_path: meta.pathname,
        content_group: meta.site_surface,
      });
    } catch {
      // ignore
    }
  }

  function ensureConsentedGa() {
    if (!isEnabled || !config.gaId) return;
    const gtag = ensureGtag(win);
    if (!gaLoaded) {
      gaLoaded = true;
      gtag("consent", "default", {
        ad_storage: "denied",
        analytics_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
        functionality_storage: "denied",
        personalization_storage: "denied",
        security_storage: "granted",
      });
      applyGoogleConsent(ANALYTICS_GRANTED, win);
      gtag("set", { content_group: currentMeta.site_surface });
      gtag("js", new Date());
      gtag("config", config.gaId, {
        content_group: currentMeta.site_surface,
        send_page_view: false,
      });
      const script = doc.createElement("script");
      script.async = true;
      script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(config.gaId)}`;
      (doc.head || doc.documentElement || doc.body).appendChild(script);
    } else {
      applyGoogleConsent(ANALYTICS_GRANTED, win);
      gtag("set", { content_group: currentMeta.site_surface });
    }
    sendGaPageView(currentMeta);
  }

  function captureConsentedPosthogPage(meta) {
    if (!win.posthog || typeof win.posthog.capture !== "function") return;
    if (lastPosthogPath === meta.pathname) return;
    lastPosthogPath = meta.pathname;
    const props = {
      site_surface: meta.site_surface,
      ...(meta.docs_section ? { docs_section: meta.docs_section } : {}),
      $current_url: pathOnlyUrl(win.location.href, win.location.origin),
      $pathname: meta.pathname,
    };
    try {
      win.posthog.capture("$pageview", props);
      if (meta.site_surface === "docs") {
        win.posthog.capture("docs_page_viewed", {
          path: meta.pathname,
          site_surface: meta.site_surface,
          docs_section: meta.docs_section,
        });
      }
    } catch {
      // ignore
    }
  }

  function configureConsentedPostHog() {
    if (!win.posthog || typeof win.posthog.init !== "function") return;
    if (!posthogLoaded) {
      posthogLoaded = true;
      win.posthog.init(config.posthogKey, {
        api_host: config.posthogHost,
        ui_host: "https://eu.posthog.com",
        persistence: "localStorage+cookie",
        person_profiles: "identified_only",
        capture_pageview: false,
        capture_pageleave: true,
        autocapture: true,
        session_recording: {
          maskAllInputs: false,
          maskInputOptions: { password: true },
        },
        before_send: (event) => {
          if (!event || !hasConsent()) return null;
          if (event.event === "$snapshot") return event;
          if (!event.properties) return event;
          const props = {
            ...event.properties,
            site_surface: currentMeta.site_surface,
            ...(currentMeta.docs_section ? { docs_section: currentMeta.docs_section } : {}),
          };
          if (typeof props.$current_url === "string") {
            props.$current_url = pathOnlyUrl(props.$current_url, win.location.origin);
          }
          if (typeof props.$referrer === "string") {
            props.$referrer = pathOnlyUrl(props.$referrer, win.location.origin);
          }
          return { ...event, properties: props };
        },
      });
    } else if (typeof win.posthog.opt_in_capturing === "function") {
      try {
        win.posthog.opt_in_capturing({ captureEventName: null });
      } catch {
        // ignore
      }
    }
    captureConsentedPosthogPage(currentMeta);
  }

  function ensureConsentedPostHog() {
    if (!isEnabled || !config.posthogKey || !config.posthogHost) return;
    if (win.posthog && typeof win.posthog.init === "function") {
      configureConsentedPostHog();
      return;
    }
    if (posthogLoading) return;
    posthogLoading = true;
    const script = doc.createElement("script");
    script.async = true;
    script.src = `${config.posthogHost}/static/array.js`;
    script.onload = () => {
      posthogLoading = false;
      if (hasConsent()) {
        configureConsentedPostHog();
      } else {
        clearPostHogStorage(win);
      }
    };
    script.onerror = () => {
      posthogLoading = false;
    };
    (doc.head || doc.documentElement || doc.body).appendChild(script);
  }

  function trackCookielessPage(meta) {
    if (lastPosthogPath === meta.pathname) return;
    lastPosthogPath = meta.pathname;
    sendCookieless("$pageview");
    if (meta.site_surface === "docs") {
      sendCookieless("docs_page_viewed", { path: meta.pathname });
    }
  }

  function syncConsent(consentValue, { withdrawn = false } = {}) {
    if (!isEnabled) return;
    currentMeta = docsSurfaceMetadata(win.location.pathname, sectionMap);
    if (consentValue === ANALYTICS_GRANTED) {
      mode = "consented";
      ensureConsentedGa();
      ensureConsentedPostHog();
      return;
    }
    const wasConsented = mode === "consented" || withdrawn;
    mode = "cookieless";
    lastGaPath = "";
    if (wasConsented) {
      applyGoogleConsent(ANALYTICS_DENIED, win);
      if (win.posthog) {
        try {
          if (typeof win.posthog.stopSessionRecording === "function") win.posthog.stopSessionRecording();
        } catch {
          // ignore
        }
        try {
          if (typeof win.posthog.opt_out_capturing === "function") win.posthog.opt_out_capturing();
        } catch {
          // ignore
        }
      }
      clearPostHogStorage(win);
      clearGoogleAnalyticsCookies(doc);
      return;
    }
    clearPostHogStorage(win);
    trackCookielessPage(currentMeta);
  }

  function trackRoute(pathname) {
    if (!isEnabled) return;
    currentMeta = docsSurfaceMetadata(pathname || win.location.pathname, sectionMap);
    if (mode === "consented") {
      sendGaPageView(currentMeta);
      if (posthogLoaded) captureConsentedPosthogPage(currentMeta);
    } else if (mode === "cookieless") {
      trackCookielessPage(currentMeta);
    }
  }

  function handlePageHide() {
    if (!isEnabled || mode !== "cookieless") return;
    sendCookieless("$pageleave", {}, true);
  }

  return {
    isEnabled,
    syncConsent,
    trackRoute,
    handlePageHide,
  };
}
