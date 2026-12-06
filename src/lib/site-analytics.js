// Unified consent-aware PostHog + GA4 client for skysay-docs.
//
// Shares the exact same consent key (`skysay_cookie_consent`), accepted state
// (`granted-visible-replay`), credential/URL redaction contract, PostHog
// project, and GA4 property as the main skysay.ai app so cross-surface visitor
// journeys stay continuous while every docs page is segmented under
// `site_surface: "docs"` / GA4 `content_group: "docs"` and `docs_section`.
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

const REDACTED = "[redacted]";
const POSTHOG_KEY_RE = /^[A-Za-z0-9_-]{8,128}$/;
const GA_ID_RE = /^G-[A-Z0-9]{4,32}$/;
const CHANNEL_TAGS = ["utm_source", "utm_medium"];
const BOT_RE =
  /bot|crawl|spider|slurp|facebookexternalhit|embedly|skypeuripreview|bingpreview|twitterbot|slackbot|linkedinbot|telegrambot|whatsapp|discordbot/i;

// Mirrors skysay/frontend error-tracking.js + analytics-replay.js + acquisition-source.js.
const SKYSAY_KEY_RE = /(^|[^A-Za-z0-9])(?:sky|tai|tapi|skygw|tgw|gw|whsec|opsess)_[A-Za-z0-9_-]{4,}/gi;
const EXTRA_SECRET_TOKEN_RE =
  /(^|[^A-Za-z0-9])(?:sk-[A-Za-z0-9_-]{12,}|(?:gh[pousr]|github_pat|glpat|xox[baprs]|phx|hf|re|rk|sk_live|sk_test|pk_live|pk_test|tok|sec|key)_[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{20,}|A(?:K|S)IA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*)?)/g;
const ASSIGNED_SECRET_RE =
  /(\\*["']?)([a-z0-9_]*(?:api[_-]?key|apikey|token|secret|password|passwd|signature|credential|authorization|nonce))\1\s*([=:])\s*(?:\\*"[^"\r\n]*\\*"|\\*'[^'\r\n]*\\*'|[^\s"',;&}\])\\]+)/gi;
const SENSITIVE_OBJECT_KEY_RE =
  /(?:api[_-]?key|apikey|authorization|bearer|client_secret|credential|one_time|otp|password|passwd|private_key|refresh_token|secret|session_key|session_token|signature|token)/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AUTHORIZATION_RE = /\b(?:bearer|basic)\s+[A-Za-z0-9._~+/=-]{4,}/gi;
const CHANNEL_ATTR_KEY_RE = /^(?:\$(?:initial|session_entry)_)?(?:utm_source|utm_medium)$/i;
const DROP_CAMPAIGN_KEY_RE =
  /^(?:\$(?:initial|session_entry)_)?(?:utm_(?:campaign|content|term)|gad_source|mc_cid|gclid|gclsrc|dclid|gbraid|wbraid|fbclid|msclkid|twclid|li_fat_id|igshid|ttclid|rdt_cid|epik|qclid|sccid|oppref|bfcid|irclid|_kx)$/i;
const ENTRY_URL_KEY_RE = /^\$(?:initial|session_entry)_url$/i;
const ENTRY_PATH_KEY_RE = /^\$(?:initial|session_entry)_pathname$/i;
const ENTRY_REFERRER_KEY_RE = /^\$(?:initial|session_entry)_referrer$/i;
const ABSOLUTE_URL_RE = /^https?:\/\/\S*$/i;
const RELATIVE_URL_RE = /^\/\S*$/;
const ATTR_URL_RE = /((?:attr__)?(?:href|src|action|formaction)=)(["'])(.*?)\2/gi;
const CONTROL_OR_EMAIL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029@]/u;
const UNICODE_PHONE_RE = /(?:\p{Nd}[^\p{L}\p{Nd}]*){7,}/u;
const URL_SYNTAX_RE = /[:/?#\\]/;
const PERCENT_ENCODED_RE = /%[0-9a-f]{2}/i;

const CREDENTIAL_FIELD_WORDS = ["token", "secret", "password", "api_key", "api-key", "api key", "apikey"];
const SESSION_REPLAY_BLOCK_SELECTOR = [
  'input[type="hidden"]',
  "[data-replay-password]",
  'input[autocomplete="one-time-code"]',
  "[data-replay-credential]",
  'input[type="password"]',
  ...CREDENTIAL_FIELD_WORDS.flatMap((word) =>
    ["name", "id", "aria-label"].flatMap((attr) => ["input", "textarea"].map((tag) => `${tag}[${attr}*="${word}" i]`)),
  ),
].join(", ");

const KNOWN_LEGACY_BLOG_PATHS = new Set([
  "/blog",
  "/blog/launch",
  "/blog/works-with-any-ai",
  "/blog/gpt-live-seven-languages",
]);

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

export function safeStorage(win, name) {
  try {
    return win?.[name] || null;
  } catch {
    return null;
  }
}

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

// Restricts reported paths strictly to known public docs/blog routes so an
// arbitrary 404 URL (e.g. /docs/alice@example.test) can never leak PII into
// cookieless or consented payloads.
export function docsSurfaceMetadata(pathname, sectionMap = DEFAULT_DOCS_SECTION_MAP) {
  const rawPath = normalizePathname(pathname);
  const lower = rawPath.toLowerCase();
  if (lower === "/blog" || lower.startsWith("/blog/")) {
    const safeBlogPath = KNOWN_LEGACY_BLOG_PATHS.has(lower) ? lower : "/blog";
    return { site_surface: "blog", pathname: safeBlogPath };
  }
  const knownSection = sectionMap.get(rawPath) || sectionMap.get(lower);
  if (knownSection) {
    return { site_surface: "docs", docs_section: knownSection, pathname: sectionMap.has(rawPath) ? rawPath : lower };
  }
  return { site_surface: "docs", docs_section: "docs", pathname: "/docs" };
}

function normalizeOrigin(raw) {
  if (typeof raw !== "string" || !raw.trim()) return "";
  try {
    const parsed = new URL(raw.trim());
    if ((parsed.protocol === "https:" || parsed.protocol === "http:") && !parsed.username && !parsed.password) {
      return parsed.origin;
    }
  } catch {
    // ignore malformed host
  }
  return "";
}

// Resolves hostname-gated production defaults first, then applies explicit
// NEXT_PUBLIC_* overrides per field (so setting only NEXT_PUBLIC_POSTHOG_HOST
// on production still works as expected). Localhost stays silent unless an
// explicit PostHog key or GA ID is provided.
export function resolveAnalyticsConfig(
  hostname = "",
  env = {
    posthogKey: ENV_POSTHOG_KEY,
    posthogHost: ENV_POSTHOG_HOST,
    gaId: ENV_GA_ID,
  },
) {
  const normalizedHost = String(hostname || "").trim().toLowerCase();
  const isProdHost = PRODUCTION_ANALYTICS_HOSTS.has(normalizedHost);

  const envKey = POSTHOG_KEY_RE.test(String(env?.posthogKey || "").trim())
    ? String(env.posthogKey).trim()
    : "";
  const envHost = normalizeOrigin(env?.posthogHost || "");
  const envGaId = GA_ID_RE.test(String(env?.gaId || "").trim()) ? String(env.gaId).trim() : "";

  const posthogKey = envKey || (isProdHost ? PRODUCTION_POSTHOG_KEY : "");
  const gaId = envGaId || (isProdHost ? PRODUCTION_GA_ID : "");
  if (!posthogKey && !gaId) {
    return { enabled: false, posthogKey: "", posthogHost: "", gaId: "" };
  }

  const posthogHost = posthogKey
    ? envHost || (isProdHost ? PRODUCTION_POSTHOG_HOST : "https://eu.i.posthog.com")
    : "";

  return {
    enabled: true,
    posthogKey,
    posthogHost,
    gaId,
  };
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
  if (!storage || (value !== ANALYTICS_GRANTED && value !== ANALYTICS_DENIED)) return false;
  try {
    storage.setItem(ANALYTICS_CONSENT_STORAGE_KEY, value);
    return true;
  } catch {
    if (value === ANALYTICS_DENIED) {
      try {
        storage.removeItem?.(ANALYTICS_CONSENT_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    return false;
  }
}

export function redactCredentialText(text) {
  if (typeof text !== "string" || !text) return text;
  return text
    .replace(SKYSAY_KEY_RE, (_m, prefix) => `${prefix || ""}${REDACTED}`)
    .replace(EXTRA_SECRET_TOKEN_RE, (_m, prefix) => `${prefix || ""}${REDACTED}`)
    .replace(ASSIGNED_SECRET_RE, (_m, quote, name, sep) =>
      quote ? `${quote}${name}${quote}${sep}${quote}${REDACTED}${quote}` : `${name}${sep}${REDACTED}`,
    )
    .replace(AUTHORIZATION_RE, REDACTED);
}

function isUrlText(text) {
  return ABSOLUTE_URL_RE.test(text) || RELATIVE_URL_RE.test(text);
}

export function pathOnlyUrl(raw, fallbackOrigin = "https://skysay.ai") {
  if (typeof raw !== "string" || !raw) return raw;
  if (ABSOLUTE_URL_RE.test(raw)) {
    try {
      const parsed = new URL(raw);
      return `${parsed.origin}${parsed.pathname}`;
    } catch {
      return raw.split(/[?#]/, 1)[0];
    }
  }
  if (RELATIVE_URL_RE.test(raw)) {
    return raw.split(/[?#]/, 1)[0];
  }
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

export function sanitizeUrl(raw, fallbackOrigin = "https://skysay.ai") {
  if (typeof raw !== "string" || !raw) return raw;
  const stripped = pathOnlyUrl(raw, fallbackOrigin);
  let decoded = stripped;
  try {
    decoded = decodeURIComponent(stripped);
  } catch {
    // keep stripped
  }
  if (redactCredentialText(decoded) !== decoded) {
    return redactCredentialText(decoded);
  }
  return redactCredentialText(stripped);
}

function redactText(text, stripUrls) {
  if (typeof text !== "string" || !text) return text;
  if (stripUrls && isUrlText(text)) return sanitizeUrl(text);
  const cleaned = stripUrls
    ? text.replace(ATTR_URL_RE, (_m, name, quote, value) => `${name}${quote}${sanitizeUrl(value)}${quote}`)
    : text;
  return redactCredentialText(cleaned);
}

export function redactCredentials(value, stripUrls, depth = 0, allowedPublicToken = "") {
  if (depth > 64) return REDACTED;
  if (typeof value === "string") return redactText(value, stripUrls);
  if (!value || typeof value !== "object") return value;
  const proto = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && proto !== Object.prototype && proto !== null) return value;
  if (Array.isArray(value)) {
    let changed = false;
    const out = value.map((item) => {
      const next = redactCredentials(item, stripUrls, depth + 1, allowedPublicToken);
      if (next !== item) changed = true;
      return next;
    });
    return changed ? out : value;
  }
  let changed = false;
  const entries = Object.entries(value).map(([key, item]) => {
    const nextKey = redactText(key, stripUrls);
    let nextVal;
    if (SENSITIVE_OBJECT_KEY_RE.test(key) && !(key === "token" && allowedPublicToken && item === allowedPublicToken)) {
      nextVal = REDACTED;
    } else {
      nextVal = redactCredentials(item, stripUrls, depth + 1, allowedPublicToken);
    }
    if (nextKey !== key || nextVal !== item) changed = true;
    return [nextKey, nextVal];
  });
  return changed ? Object.fromEntries(entries) : value;
}

function sanitizeReplayEvent(event, allowedPublicToken = "") {
  try {
    const snapshots = event?.properties?.$snapshot_data;
    if (!Array.isArray(snapshots)) return null;
    const cleaned = [];
    for (const snap of snapshots) {
      if (snap && snap.cv) return null;
      cleaned.push(redactCredentials(snap, true, 0, allowedPublicToken));
    }
    return { ...event, properties: { ...event.properties, $snapshot_data: cleaned } };
  } catch {
    return null;
  }
}

function isOpaqueToken(text) {
  if (UUID_RE.test(text)) return true;
  if (text.length >= 16 && /={1,2}$/.test(text) && /^[A-Za-z0-9+/_-]+={1,2}$/.test(text)) return true;
  const segments = text.split(/[^A-Za-z0-9]+/).filter(Boolean);
  let mixedAlnumSegments = 0;
  for (const seg of segments) {
    const hasLetter = /[A-Za-z]/.test(seg);
    const hasDigit = /[0-9]/.test(seg);
    if (hasLetter && hasDigit && seg.length >= 6) mixedAlnumSegments += 1;
    if (seg.length >= 16 && /^[0-9a-f]+$/i.test(seg) && hasDigit && /[a-f]/i.test(seg)) return true;
    if (seg.length >= 20) {
      if (hasLetter && hasDigit) return true;
      let transitions = 0;
      let prev = 0;
      for (let i = 0; i < seg.length; i += 1) {
        const ch = seg[i];
        const cur = ch >= "A" && ch <= "Z" ? 1 : ch >= "a" && ch <= "z" ? 2 : 0;
        if (cur !== 0 && prev !== 0 && cur !== prev) transitions += 1;
        if (cur !== 0) prev = cur;
      }
      if (transitions >= 3) return true;
    }
  }
  return mixedAlnumSegments >= 2;
}

export function cleanChannelTag(raw) {
  if (typeof raw !== "string") return null;
  const label = raw.trim();
  if (!label || label.length > 64) return null;
  if (PERCENT_ENCODED_RE.test(label)) return null;
  const normalized = label.normalize("NFKC");
  if (!normalized || normalized.length > 64) return null;
  if (CONTROL_OR_EMAIL_RE.test(normalized)) return null;
  if (UNICODE_PHONE_RE.test(normalized)) return null;
  if (redactCredentialText(normalized) !== normalized) return null;
  if (isOpaqueToken(normalized)) return null;
  if (URL_SYNTAX_RE.test(normalized)) return null;
  return label;
}

function scrubSdkAttribution(record, sectionMap, fallbackOrigin = "https://skysay.ai") {
  if (!record || typeof record !== "object" || Array.isArray(record)) return record;
  const out = { ...record };
  for (const [key, val] of Object.entries(out)) {
    if (CHANNEL_ATTR_KEY_RE.test(key)) {
      const cleaned = typeof val === "string" ? cleanChannelTag(val) : null;
      if (cleaned) out[key] = cleaned;
      else delete out[key];
    } else if (DROP_CAMPAIGN_KEY_RE.test(key)) {
      delete out[key];
    } else if (ENTRY_URL_KEY_RE.test(key)) {
      if (typeof val === "string") {
        let origin = fallbackOrigin;
        try {
          const parsed = new URL(val, fallbackOrigin);
          if (parsed.protocol === "https:" || parsed.protocol === "http:") origin = parsed.origin;
        } catch {
          // keep fallbackOrigin
        }
        const safeMeta = docsSurfaceMetadata(val, sectionMap);
        out[key] = `${origin}${safeMeta.pathname}`;
      } else {
        delete out[key];
      }
    } else if (ENTRY_PATH_KEY_RE.test(key)) {
      if (typeof val === "string") out[key] = docsSurfaceMetadata(val, sectionMap).pathname;
      else delete out[key];
    } else if (ENTRY_REFERRER_KEY_RE.test(key)) {
      if (typeof val === "string") out[key] = cookielessReferrer(val);
      else delete out[key];
    } else if ((key === "$set" || key === "$set_once") && val && typeof val === "object" && !Array.isArray(val)) {
      out[key] = scrubSdkAttribution(val, sectionMap, fallbackOrigin);
    }
  }
  return out;
}

export function cookielessUrlAndTags(href, safePathname = "/docs") {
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
      url: `${parsed.origin}${safePathname}${query ? `?${query}` : ""}`,
      pathname: safePathname,
      host: parsed.host,
      tags,
    };
  } catch {
    return { url: safePathname, pathname: safePathname, host: "", tags: {} };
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

function clearStorageByPredicate(win, predicate) {
  for (const name of ["localStorage", "sessionStorage"]) {
    try {
      const storage = safeStorage(win, name);
      if (!storage) continue;
      const keys = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key) keys.push(key);
      }
      for (const key of keys) {
        if (predicate(key)) storage.removeItem(key);
      }
    } catch {
      // ignore blocked storage
    }
  }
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

const isPostHogArtifact = (name) => POSTHOG_STORAGE_PREFIXES.some((prefix) => name.startsWith(prefix));
const isGoogleArtifact = (name) => name.startsWith("_ga") || name === "_gid";

export function clearPostHogStorage(win = globalThis.window) {
  clearStorageByPredicate(win, isPostHogArtifact);
  clearCookiesByPredicate(win?.document, isPostHogArtifact);
}

export function clearGoogleAnalyticsStorage(win = globalThis.window) {
  clearStorageByPredicate(win, isGoogleArtifact);
  clearCookiesByPredicate(win?.document, isGoogleArtifact);
}

export function clearGoogleAnalyticsCookies(doc = globalThis.document) {
  clearCookiesByPredicate(doc, isGoogleArtifact);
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
// transition (cookieless -> consented -> SPA route -> withdrawal -> regrant) is
// unit-tested.
export function createDocsAnalyticsController({
  win = globalThis.window,
  config,
  sectionMap = DEFAULT_DOCS_SECTION_MAP,
} = {}) {
  const doc = win?.document;
  let mode = "idle";
  let posthogLoaded = false;
  let posthogLoading = false;
  let replayStopped = false;
  let gaLoaded = false;
  let gaScriptLoaded = false;
  let gaScriptEl = null;
  let posthogScriptEl = null;
  let disposed = false;
  let ownConsentGate = null;
  let lastCookielessPath = "";
  let lastConsentedPosthogPath = "";
  let lastGaPath = "";
  const pendingPosthogRoutes = [];
  let currentMeta = docsSurfaceMetadata(win?.location?.pathname || "/docs", sectionMap);
  let authoritativeConsent;
  let consentGeneration = 0;
  const dispatchGenSym = typeof Symbol === "function" ? Symbol("skysayConsentGen") : null;
  const payloadDispatchGen = typeof WeakMap === "function" ? new WeakMap() : null;

  const isEnabled = Boolean(config?.enabled && win && doc && !isCrawler(win.navigator));

  function hasConsent() {
    if (disposed) return false;
    if (authoritativeConsent !== undefined) {
      if (authoritativeConsent !== ANALYTICS_GRANTED) return false;
      return storedAnalyticsConsent(safeStorage(win, "localStorage")) !== ANALYTICS_DENIED;
    }
    return storedAnalyticsConsent(safeStorage(win, "localStorage")) === ANALYTICS_GRANTED;
  }

  function sanitizedGaReferrer() {
    const ref = cookielessReferrer(doc.referrer);
    return ref === "$direct" ? "" : ref;
  }

  function emptyOwnArrays(obj) {
    if (!obj || typeof obj !== "object") return;
    for (const key of Object.keys(obj)) {
      if (Array.isArray(obj[key])) obj[key].length = 0;
    }
  }

  function findRetryQueue(ph) {
    if (!ph || typeof ph !== "object") return null;
    if (ph._retryQueue && typeof ph._retryQueue === "object") return ph._retryQueue;
    for (const key of Object.keys(ph)) {
      const val = ph[key];
      if (val && typeof val === "object" && typeof val.retriableRequest === "function") return val;
    }
    return null;
  }

  function findRequestQueue(ph) {
    if (!ph || typeof ph !== "object") return null;
    if (ph._requestQueue && typeof ph._requestQueue === "object") return ph._requestQueue;
    for (const key of Object.keys(ph)) {
      const val = ph[key];
      if (
        val &&
        typeof val === "object" &&
        typeof val.enqueue === "function" &&
        typeof val.enable === "function" &&
        typeof val.unload === "function"
      ) {
        return val;
      }
    }
    return null;
  }

  function clearRetryQueueState(rq) {
    if (!rq || typeof rq !== "object") return;
    if (rq._poller && typeof clearTimeout === "function") clearTimeout(rq._poller);
    rq._poller = undefined;
    rq._isPolling = false;
    if (Array.isArray(rq._queue)) rq._queue.length = 0;
    emptyOwnArrays(rq);
  }

  function clearRequestQueueState(q) {
    if (!q || typeof q !== "object") return;
    if (typeof q._clearFlushTimeout === "function") q._clearFlushTimeout();
    if (Array.isArray(q._queue)) q._queue.length = 0;
    emptyOwnArrays(q);
    q._isPaused = true;
  }

  function isStaleRetryPayload(reqOpts) {
    if (!reqOpts || typeof reqOpts !== "object") return false;
    if (dispatchGenSym && typeof reqOpts[dispatchGenSym] === "number") {
      if (reqOpts[dispatchGenSym] !== consentGeneration) return true;
    }
    if (
      payloadDispatchGen &&
      reqOpts.data &&
      typeof reqOpts.data === "object" &&
      payloadDispatchGen.has(reqOpts.data) &&
      payloadDispatchGen.get(reqOpts.data) !== consentGeneration
    ) {
      return true;
    }
    return false;
  }

  function pruneStaleRetryEntries(rq, gate) {
    if (!rq || typeof rq !== "object") return;
    const filterList = (list) => {
      if (!Array.isArray(list)) return;
      for (let i = list.length - 1; i >= 0; i -= 1) {
        const entry = list[i];
        const reqOpts = entry && typeof entry === "object" && "requestOptions" in entry ? entry.requestOptions : entry;
        if (gate.isStale(reqOpts)) list.splice(i, 1);
      }
    };
    filterList(rq._queue);
    for (const key of Object.keys(rq)) {
      if (Array.isArray(rq[key])) filterList(rq[key]);
    }
  }

  function filterBeforeSend(event) {
    if (!event || !hasConsent()) return null;
    if (event.event === "$snapshot") return sanitizeReplayEvent(event, config.posthogKey);
    const redacted = redactCredentials(event, true, 0, config.posthogKey);
    if (!redacted || typeof redacted !== "object") return redacted;
    const origin = win?.location?.origin || "https://skysay.ai";
    const nextEvent = { ...redacted };
    if (nextEvent.$set && typeof nextEvent.$set === "object" && !Array.isArray(nextEvent.$set)) {
      nextEvent.$set = scrubSdkAttribution(nextEvent.$set, sectionMap, origin);
    }
    if (nextEvent.$set_once && typeof nextEvent.$set_once === "object" && !Array.isArray(nextEvent.$set_once)) {
      nextEvent.$set_once = scrubSdkAttribution(nextEvent.$set_once, sectionMap, origin);
    }
    if (!nextEvent.properties || typeof nextEvent.properties !== "object") return nextEvent;
    const explicitPath =
      event.event === "$pageview" && typeof nextEvent.properties.$pathname === "string"
        ? nextEvent.properties.$pathname
        : event.event === "docs_page_viewed" && typeof nextEvent.properties.path === "string"
          ? nextEvent.properties.path
          : null;
    const eventMeta =
      explicitPath !== null ? docsSurfaceMetadata(explicitPath, sectionMap) : currentMeta;
    const props = scrubSdkAttribution(
      {
        ...nextEvent.properties,
        site_surface: eventMeta.site_surface,
        $current_url: `${origin}${eventMeta.pathname}`,
        $pathname: eventMeta.pathname,
        $referrer: cookielessReferrer(doc.referrer),
      },
      sectionMap,
      origin,
    );
    if (event.event === "docs_page_viewed") {
      props.path = eventMeta.pathname;
    }
    if (eventMeta.docs_section) {
      props.docs_section = eventMeta.docs_section;
    } else {
      delete props.docs_section;
    }
    nextEvent.properties = props;
    return nextEvent;
  }

  function installPostHogWithdrawalGuard(ph) {
    if (!ph || typeof ph !== "object") return;
    const gate = {
      hasConsent: () => hasConsent(),
      isStale: (reqOpts) => isStaleRetryPayload(reqOpts),
      beforeSend: (event) => filterBeforeSend(event),
      tagDispatch: (options) => {
        let tagged = options;
        if (options && typeof options === "object") {
          if (payloadDispatchGen && options.data && typeof options.data === "object") {
            payloadDispatchGen.set(options.data, consentGeneration);
          }
          if (dispatchGenSym) {
            tagged = { ...options, [dispatchGenSym]: consentGeneration };
          }
        }
        return tagged;
      },
    };
    ownConsentGate = gate;
    ph.__skysayConsentGate = gate;
    const activeGate = () => ph.__skysayConsentGate || gate;

    if (!ph.__skysayTransportGuarded) {
      ph.__skysayTransportGuarded = true;
      if (typeof ph._send_request === "function") {
        const origSendRequest = ph._send_request;
        ph._send_request = function (options, ...rest) {
          const g = activeGate();
          if (!g.hasConsent() || g.isStale(options)) return;
          return origSendRequest.call(this, options, ...rest);
        };
      }
      if (typeof ph._send_retriable_request === "function") {
        const origSendRetriable = ph._send_retriable_request;
        ph._send_retriable_request = function (options, ...rest) {
          const g = activeGate();
          if (!g.hasConsent() || g.isStale(options)) return;
          return origSendRetriable.call(this, options, ...rest);
        };
      }
    }
    const rl = ph.rateLimiter;
    if (rl && typeof rl === "object" && !rl.__skysayConsentGuarded && typeof rl.isServerRateLimited === "function") {
      rl.__skysayConsentGuarded = true;
      const origIsServerRateLimited = rl.isServerRateLimited;
      rl.isServerRateLimited = function (...args) {
        if (!activeGate().hasConsent()) return true;
        return origIsServerRateLimited.apply(this, args);
      };
    }
    const rq = findRetryQueue(ph);
    if (rq && typeof rq === "object" && !rq.__skysayConsentGuarded) {
      rq.__skysayConsentGuarded = true;
      if (typeof rq.retriableRequest === "function") {
        const origRetriable = rq.retriableRequest;
        rq.retriableRequest = function (options, transportOverride) {
          const g = activeGate();
          if (!g.hasConsent() || g.isStale(options)) return;
          return origRetriable.call(this, g.tagDispatch(options), transportOverride);
        };
      }
      if (typeof rq._enqueue === "function") {
        const origEnqueue = rq._enqueue;
        rq._enqueue = function (requestOptions, retryAfterMs) {
          const g = activeGate();
          if (!g.hasConsent()) {
            clearRetryQueueState(this);
            return;
          }
          if (g.isStale(requestOptions)) {
            return;
          }
          return origEnqueue.call(this, requestOptions, retryAfterMs);
        };
      }
      if (typeof rq._flush === "function") {
        const origRetryFlush = rq._flush;
        rq._flush = function (...args) {
          const g = activeGate();
          if (!g.hasConsent()) {
            clearRetryQueueState(this);
            return;
          }
          pruneStaleRetryEntries(this, g);
          return origRetryFlush.apply(this, args);
        };
      }
      if (typeof rq.unload === "function") {
        const origRetryUnload = rq.unload;
        rq.unload = function (...args) {
          const g = activeGate();
          if (!g.hasConsent()) {
            clearRetryQueueState(this);
          } else {
            pruneStaleRetryEntries(this, g);
          }
          return origRetryUnload.apply(this, args);
        };
      }
    }
    const reqQ = findRequestQueue(ph);
    if (reqQ && typeof reqQ === "object" && !reqQ.__skysayConsentGuarded) {
      reqQ.__skysayConsentGuarded = true;
      if (typeof reqQ.enqueue === "function") {
        const origReqEnqueue = reqQ.enqueue;
        reqQ.enqueue = function (...args) {
          if (!activeGate().hasConsent()) return;
          return origReqEnqueue.apply(this, args);
        };
      }
      if (typeof reqQ._flush === "function") {
        const origReqFlush = reqQ._flush;
        reqQ._flush = function (...args) {
          if (!activeGate().hasConsent()) {
            clearRequestQueueState(this);
            return;
          }
          return origReqFlush.apply(this, args);
        };
      }
      if (typeof reqQ.unload === "function") {
        const origReqUnload = reqQ.unload;
        reqQ.unload = function (...args) {
          if (!activeGate().hasConsent()) {
            clearRequestQueueState(this);
          }
          return origReqUnload.apply(this, args);
        };
      }
    }
  }

  function discardPendingPostHogRequests(ph) {
    if (!ph) return;
    try {
      installPostHogWithdrawalGuard(ph);
    } catch {
      // ignore
    }
    try {
      const reqQ = findRequestQueue(ph);
      clearRequestQueueState(reqQ);
      if (reqQ && typeof reqQ.unload === "function") reqQ.unload();
    } catch {
      // ignore
    }
    try {
      const rq = findRetryQueue(ph);
      clearRetryQueueState(rq);
      if (rq && typeof rq.unload === "function") rq.unload();
    } catch {
      // ignore
    }
    try {
      if (Array.isArray(ph.__request_queue)) ph.__request_queue.length = 0;
    } catch {
      // ignore
    }
  }

  function setGaDisabled(disabled) {
    if (!config?.gaId) return;
    try {
      win[`ga-disable-${config.gaId}`] = Boolean(disabled);
    } catch {
      // ignore
    }
  }

  function cancelPendingGaCommands() {
    if (!Array.isArray(win?.dataLayer)) return;
    const kept = [];
    for (const entry of win.dataLayer) {
      const cmd = entry?.[0];
      if (cmd === "config" || cmd === "event") continue;
      if (cmd === "consent" && entry[1] === "update" && entry[2]?.analytics_storage === "granted") {
        continue;
      }
      kept.push(entry);
    }
    win.dataLayer.length = 0;
    win.dataLayer.push(...kept);
  }

  function gaSurfaceParams(meta) {
    return {
      content_group: meta.site_surface,
      site_surface: meta.site_surface,
      page_location: `${win.location.origin}${meta.pathname}`,
      page_path: meta.pathname,
      page_referrer: sanitizedGaReferrer(),
      ...(meta.docs_section ? { docs_section: meta.docs_section } : {}),
    };
  }

  function buildCookielessPayload(eventName, extraProps = {}) {
    const info = cookielessUrlAndTags(win.location.href, currentMeta.pathname);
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

  // Always uses credential-free, referrer-free keepalive fetch (never
  // sendBeacon, whose credentials mode includes parent-domain cookies).
  function sendCookieless(eventName, extraProps = {}) {
    if (!isEnabled || !config.posthogKey || !config.posthogHost || typeof win.fetch !== "function") return;
    const endpoint = `${config.posthogHost}/e/`;
    const body = JSON.stringify(buildCookielessPayload(eventName, extraProps));
    try {
      const req = win.fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        keepalive: true,
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      if (req && typeof req.catch === "function") req.catch(() => {});
    } catch {
      // Analytics must never interrupt docs navigation.
    }
  }

  function sendGaPageView(meta) {
    if (!isEnabled || !config.gaId || !hasConsent()) return;
    if (lastGaPath === meta.pathname) return;
    const gtag = ensureGtag(win);
    lastGaPath = meta.pathname;
    const surfaceParams = gaSurfaceParams(meta);
    try {
      gtag("set", surfaceParams);
      gtag("event", "page_view", {
        send_to: config.gaId,
        ...surfaceParams,
      });
    } catch {
      // ignore
    }
  }

  function ensureConsentedGa() {
    if (!isEnabled || !config.gaId) return;
    setGaDisabled(false);
    const gtag = ensureGtag(win);
    const surfaceParams = gaSurfaceParams(currentMeta);
    if (!gaLoaded) {
      gaLoaded = true;
      gaScriptLoaded = false;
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
      gtag("set", surfaceParams);
      gtag("js", new Date());
      gtag("config", config.gaId, {
        ...surfaceParams,
        send_page_view: false,
      });
      const script = doc.createElement("script");
      script.async = true;
      script.referrerPolicy = "no-referrer";
      script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(config.gaId)}`;
      script.onload = () => {
        if (disposed) return;
        gaScriptLoaded = true;
        if (!hasConsent()) {
          setGaDisabled(true);
          applyGoogleConsent(ANALYTICS_DENIED, win);
          clearGoogleAnalyticsStorage(win);
        }
      };
      gaScriptEl = script;
      (doc.head || doc.documentElement || doc.body).appendChild(script);
    } else {
      applyGoogleConsent(ANALYTICS_GRANTED, win);
      gtag("set", surfaceParams);
    }
    sendGaPageView(currentMeta);
  }

  function enqueuePendingPosthogRoute(meta) {
    const lastQueued = pendingPosthogRoutes[pendingPosthogRoutes.length - 1];
    if (lastQueued && lastQueued.pathname === meta.pathname) return;
    if (pendingPosthogRoutes.length >= 20) pendingPosthogRoutes.shift();
    pendingPosthogRoutes.push(meta);
  }

  function captureConsentedPosthogPage(meta) {
    if (!win.posthog || typeof win.posthog.capture !== "function") return;
    if (lastConsentedPosthogPath === meta.pathname) return;
    lastConsentedPosthogPath = meta.pathname;
    const props = {
      site_surface: meta.site_surface,
      ...(meta.docs_section ? { docs_section: meta.docs_section } : {}),
      $current_url: `${win.location.origin}${meta.pathname}`,
      $pathname: meta.pathname,
      $referrer: cookielessReferrer(doc.referrer),
    };
    try {
      win.posthog.capture("$pageview", props);
      if (meta.site_surface === "docs") {
        win.posthog.capture("docs_page_viewed", {
          path: meta.pathname,
          site_surface: meta.site_surface,
          ...(meta.docs_section ? { docs_section: meta.docs_section } : {}),
          $current_url: `${win.location.origin}${meta.pathname}`,
          $pathname: meta.pathname,
        });
      }
    } catch {
      // ignore
    }
  }

  function flushPendingPosthogRoutes() {
    const routes = pendingPosthogRoutes.splice(0);
    if (routes.length === 0) {
      captureConsentedPosthogPage(currentMeta);
      return;
    }
    for (const meta of routes) {
      captureConsentedPosthogPage(meta);
    }
  }

  function configureConsentedPostHog() {
    if (!win.posthog || typeof win.posthog.init !== "function") return;
    installPostHogWithdrawalGuard(win.posthog);
    if (!posthogLoaded) {
      posthogLoaded = true;
      win.posthog.init(config.posthogKey, {
        api_host: config.posthogHost,
        ui_host: "https://eu.posthog.com",
        persistence: "localStorage+cookie",
        opt_out_capturing_by_default: true,
        opt_out_persistence_by_default: true,
        save_campaign_params: false,
        save_referrer: false,
        disable_compression: true,
        disable_beacon: true,
        __preview_disable_beacon: true,
        fetch_options: { referrerPolicy: "no-referrer" },
        prepare_external_dependency_script: (script) => {
          if (script) script.referrerPolicy = "no-referrer";
          return script;
        },
        person_profiles: "identified_only",
        capture_pageview: false,
        capture_pageleave: true,
        autocapture: true,
        disable_session_recording: false,
        enable_recording_console_log: false,
        capture_performance: { network_timing: false, web_vitals_attribution: false },
        session_recording: {
          compress_events: false,
          maskAllInputs: true,
          maskInputOptions: { password: true },
          blockClass: "ph-no-capture",
          blockSelector: SESSION_REPLAY_BLOCK_SELECTOR,
          recordHeaders: false,
          recordBody: false,
          recordCrossOriginIframes: false,
          captureCanvas: { recordCanvas: false },
          maskCapturedNetworkRequestFn: (request) =>
            typeof request?.name === "string" ? { ...request, name: sanitizeUrl(request.name) } : request,
        },
        loaded: (ph) => {
          installPostHogWithdrawalGuard(ph);
        },
        before_send: (event) => {
          const gate = win.posthog?.__skysayConsentGate;
          return gate && typeof gate.beforeSend === "function" ? gate.beforeSend(event) : null;
        },
      });
    }
    installPostHogWithdrawalGuard(win.posthog);
    if (typeof win.posthog.opt_in_capturing === "function") {
      try {
        win.posthog.opt_in_capturing({ captureEventName: null });
      } catch {
        // ignore
      }
    }
    try {
      const resumedRq = findRetryQueue(win.posthog);
      if (resumedRq && typeof resumedRq.resume === "function") resumedRq.resume();
      const resumedReqQ = findRequestQueue(win.posthog);
      if (resumedReqQ && typeof resumedReqQ.enable === "function") resumedReqQ.enable();
    } catch {
      // ignore
    }
    if (replayStopped && typeof win.posthog.startSessionRecording === "function") {
      try {
        win.posthog.startSessionRecording();
        replayStopped = false;
      } catch {
        // ignore
      }
    }
    flushPendingPosthogRoutes();
  }

  function ensureConsentedPostHog() {
    if (!isEnabled || !config.posthogKey || !config.posthogHost) return;
    enqueuePendingPosthogRoute(currentMeta);
    if (win.posthog && typeof win.posthog.init === "function") {
      configureConsentedPostHog();
      return;
    }
    if (posthogLoading) return;
    posthogLoading = true;
    const script = doc.createElement("script");
    script.async = true;
    script.referrerPolicy = "no-referrer";
    script.src = `${config.posthogHost}/static/array.js`;
    posthogScriptEl = script;
    script.onload = () => {
      posthogLoading = false;
      if (disposed) return;
      if (hasConsent()) {
        configureConsentedPostHog();
      } else {
        pendingPosthogRoutes.length = 0;
        clearPostHogStorage(win);
      }
    };
    script.onerror = () => {
      posthogLoading = false;
    };
    (doc.head || doc.documentElement || doc.body).appendChild(script);
  }

  function trackCookielessPage(meta) {
    if (lastCookielessPath === meta.pathname) return;
    lastCookielessPath = meta.pathname;
    sendCookieless("$pageview");
    if (meta.site_surface === "docs") {
      sendCookieless("docs_page_viewed", { path: meta.pathname });
    }
  }

  function syncConsent(consentValue, { withdrawn = false } = {}) {
    if (!isEnabled || disposed) return;
    currentMeta = docsSurfaceMetadata(win.location.pathname, sectionMap);
    authoritativeConsent =
      consentValue === ANALYTICS_GRANTED
        ? ANALYTICS_GRANTED
        : consentValue === ANALYTICS_DENIED
          ? ANALYTICS_DENIED
          : null;
    if (consentValue === ANALYTICS_GRANTED) {
      mode = "consented";
      ensureConsentedGa();
      ensureConsentedPostHog();
      return;
    }
    const wasConsented = mode === "consented" || withdrawn;
    mode = "cookieless";
    lastGaPath = "";
    lastConsentedPosthogPath = "";
    pendingPosthogRoutes.length = 0;
    setGaDisabled(true);
    if (wasConsented) {
      consentGeneration += 1;
      if (!gaScriptLoaded) {
        if (gaScriptEl && typeof gaScriptEl.remove === "function") {
          try {
            gaScriptEl.remove();
          } catch {
            // ignore
          }
        }
        gaScriptEl = null;
        gaLoaded = false;
        cancelPendingGaCommands();
      }
      applyGoogleConsent(ANALYTICS_DENIED, win);
      if (win.posthog) {
        try {
          if (typeof win.posthog.stopSessionRecording === "function") {
            win.posthog.stopSessionRecording();
            replayStopped = true;
          }
        } catch {
          // ignore
        }
        try {
          if (typeof win.posthog.reset === "function") win.posthog.reset(true);
        } catch {
          // ignore
        }
        try {
          if (typeof win.posthog.opt_out_capturing === "function") win.posthog.opt_out_capturing();
        } catch {
          // ignore
        }
        discardPendingPostHogRequests(win.posthog);
      }
      clearPostHogStorage(win);
      clearGoogleAnalyticsStorage(win);
      return;
    }
    clearPostHogStorage(win);
    clearGoogleAnalyticsStorage(win);
    trackCookielessPage(currentMeta);
  }

  function trackRoute(pathname) {
    if (!isEnabled || disposed) return;
    currentMeta = docsSurfaceMetadata(pathname || win.location.pathname, sectionMap);
    if (mode === "consented") {
      sendGaPageView(currentMeta);
      if (posthogLoaded) {
        captureConsentedPosthogPage(currentMeta);
      } else {
        enqueuePendingPosthogRoute(currentMeta);
      }
    } else if (mode === "cookieless") {
      trackCookielessPage(currentMeta);
    }
  }

  function handlePageHide() {
    if (!isEnabled || disposed || mode !== "cookieless") return;
    sendCookieless("$pageleave");
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    posthogLoading = false;
    pendingPosthogRoutes.length = 0;
    if (ownConsentGate && win.posthog && win.posthog.__skysayConsentGate === ownConsentGate) {
      win.posthog.__skysayConsentGate = null;
    }
    if (gaScriptEl) {
      gaScriptEl.onload = null;
      gaScriptEl.onerror = null;
      gaScriptEl = null;
    }
    if (posthogScriptEl) {
      posthogScriptEl.onload = null;
      posthogScriptEl.onerror = null;
      posthogScriptEl = null;
    }
  }

  return {
    isEnabled,
    syncConsent,
    trackRoute,
    handlePageHide,
    dispose,
  };
}
