import assert from "node:assert/strict";
import test from "node:test";

import {
  ANALYTICS_CONSENT_STORAGE_KEY,
  ANALYTICS_DENIED,
  ANALYTICS_GRANTED,
  POSTHOG_COOKIELESS_DISTINCT_ID,
  createDocsAnalyticsController,
  docsSurfaceMetadata,
  persistAnalyticsConsent,
  resolveAnalyticsConfig,
  storedAnalyticsConsent,
} from "../src/lib/site-analytics.js";
import {
  PRODUCTION_GA_ID,
  PRODUCTION_POSTHOG_HOST,
  PRODUCTION_POSTHOG_KEY,
} from "../src/lib/public-analytics-config.js";

class MemoryStorage {
  constructor(initial = {}) {
    this.map = new Map(Object.entries(initial));
    this.writes = [];
  }
  get length() {
    return this.map.size;
  }
  key(index) {
    return [...this.map.keys()][index] ?? null;
  }
  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }
  setItem(key, value) {
    this.writes.push([key, String(value)]);
    this.map.set(key, String(value));
  }
  removeItem(key) {
    this.map.delete(key);
  }
}

function createFakeBrowser({
  url = "https://skysay.ai/docs/changelog?utm_source=github&utm_medium=referral&gclid=drop&email=user@example.test",
  referrer = "https://github.com/skysay-ai/skysay-docs/pull/1?token=secret",
  local = {},
  cookies = [],
} = {}) {
  const localStorage = new MemoryStorage(local);
  const sessionStorage = new MemoryStorage();
  const jar = new Map(cookies.map((name) => [name, "1"]));
  const fetches = [];
  const beacons = [];
  const appendedScripts = [];
  const doc = {
    referrer,
    location: new URL(url),
    get cookie() {
      return [...jar.keys()].map((name) => `${name}=1`).join("; ");
    },
    set cookie(value) {
      if (/Max-Age=0/.test(value)) jar.delete(value.split("=", 1)[0]);
    },
    createElement: (tag) => ({ tagName: tag.toUpperCase(), async: false, src: "", onload: null, onerror: null }),
    head: {
      appendChild: (node) => {
        appendedScripts.push(node);
        return node;
      },
    },
  };
  const win = {
    location: new URL(url),
    navigator: {
      userAgent: "Mozilla/5.0 Chrome/135.0.0.0",
      sendBeacon: (endpoint, payload) => {
        beacons.push({ endpoint, payload });
        return true;
      },
    },
    localStorage,
    sessionStorage,
    document: doc,
    fetch: async (endpoint, init) => {
      fetches.push({ endpoint, init });
      return { ok: true, status: 200 };
    },
  };
  return { win, doc, localStorage, sessionStorage, jar, fetches, beacons, appendedScripts };
}

test("resolveAnalyticsConfig gates production defaults to skysay.ai and lets env vars override", () => {
  assert.deepEqual(resolveAnalyticsConfig("localhost", {}), {
    enabled: false,
    posthogKey: "",
    posthogHost: "",
    gaId: "",
  });
  assert.deepEqual(resolveAnalyticsConfig("127.0.0.1", {}), {
    enabled: false,
    posthogKey: "",
    posthogHost: "",
    gaId: "",
  });
  assert.deepEqual(resolveAnalyticsConfig("skysay.ai", {}), {
    enabled: true,
    posthogKey: PRODUCTION_POSTHOG_KEY,
    posthogHost: PRODUCTION_POSTHOG_HOST,
    gaId: PRODUCTION_GA_ID,
  });
  assert.deepEqual(
    resolveAnalyticsConfig("127.0.0.1", {
      posthogKey: "phc_local_e2e_12345",
      posthogHost: "http://127.0.0.1:4100/ignored",
      gaId: "G-LOCALTEST1",
    }),
    {
      enabled: true,
      posthogKey: "phc_local_e2e_12345",
      posthogHost: "http://127.0.0.1:4100",
      gaId: "G-LOCALTEST1",
    },
  );
});

test("docsSurfaceMetadata maps docs sections from meta.json and separates legacy /blog routes", () => {
  assert.deepEqual(docsSurfaceMetadata("/docs"), {
    site_surface: "docs",
    docs_section: "get-started",
    pathname: "/docs",
  });
  assert.deepEqual(docsSurfaceMetadata("/docs/changelog"), {
    site_surface: "docs",
    docs_section: "release-log",
    pathname: "/docs/changelog",
  });
  assert.deepEqual(docsSurfaceMetadata("/docs/rest-endpoints"), {
    site_surface: "docs",
    docs_section: "api-reference",
    pathname: "/docs/rest-endpoints",
  });
  assert.deepEqual(docsSurfaceMetadata("/docs/mcp"), {
    site_surface: "docs",
    docs_section: "mcp-tools",
    pathname: "/docs/mcp",
  });
  assert.deepEqual(docsSurfaceMetadata("/blog/launch"), {
    site_surface: "blog",
    pathname: "/blog/launch",
  });
});

test("docs analytics runs cookieless before consent, upgrades cleanly on Accept, and sweeps storage on withdrawal", () => {
  const browser = createFakeBrowser({
    cookies: ["SKYSAY_LOCALE"],
  });
  const config = resolveAnalyticsConfig("skysay.ai", {});
  const controller = createDocsAnalyticsController({ win: browser.win, config });

  // 1. Pre-consent cookieless load: zero cookies, zero storage writes, zero third-party scripts.
  controller.syncConsent(null);
  assert.equal(browser.appendedScripts.length, 0);
  assert.equal(browser.localStorage.writes.length, 0);
  assert.equal(browser.fetches.length, 2, "$pageview and docs_page_viewed");
  const pv = JSON.parse(browser.fetches[0].init.body);
  assert.equal(pv.event, "$pageview");
  assert.equal(pv.distinct_id, POSTHOG_COOKIELESS_DISTINCT_ID);
  assert.equal(pv.properties.$cookieless_mode, true);
  assert.equal(pv.properties.site_surface, "docs");
  assert.equal(pv.properties.docs_section, "release-log");
  assert.equal(pv.properties.$current_url, "https://skysay.ai/docs/changelog?utm_source=github&utm_medium=referral");
  assert.equal(pv.properties.$referrer, "https://github.com");
  assert.equal(JSON.stringify(pv).includes("gclid"), false);
  assert.equal(JSON.stringify(pv).includes("user@example.test"), false);

  const docsEvt = JSON.parse(browser.fetches[1].init.body);
  assert.equal(docsEvt.event, "docs_page_viewed");
  assert.equal(docsEvt.properties.site_surface, "docs");
  assert.equal(docsEvt.properties.docs_section, "release-log");

  // 2. Grant consent: loads GA4 Consent Mode v2 (content_group: "docs") + PostHog array.js.
  assert.equal(persistAnalyticsConsent(browser.localStorage, ANALYTICS_GRANTED), true);
  assert.equal(storedAnalyticsConsent(browser.localStorage), ANALYTICS_GRANTED);
  controller.syncConsent(ANALYTICS_GRANTED);

  const srcs = browser.appendedScripts.map((n) => n.src);
  assert.ok(srcs.includes(`https://www.googletagmanager.com/gtag/js?id=${PRODUCTION_GA_ID}`));
  assert.ok(srcs.includes(`${PRODUCTION_POSTHOG_HOST}/static/array.js`));

  const dl = browser.win.dataLayer.map((e) => Array.from(e));
  assert.equal(dl[0][0], "consent");
  assert.equal(dl[0][1], "default");
  assert.equal(dl[0][2].analytics_storage, "denied");
  assert.equal(dl[1][0], "consent");
  assert.equal(dl[1][1], "update");
  assert.equal(dl[1][2].analytics_storage, "granted");
  const gaPv = dl.find((e) => e[0] === "event" && e[1] === "page_view");
  assert.ok(gaPv, "GA4 page_view fired on consent grant");
  assert.equal(gaPv[2].content_group, "docs");
  assert.equal(gaPv[2].page_location, "https://skysay.ai/docs/changelog");

  // Simulate PostHog array.js loading and subsequent SPA navigation.
  const phCaptures = [];
  const phLifecycle = [];
  browser.win.posthog = {
    init: (_key, opts) => phLifecycle.push(["init", opts]),
    capture: (event, props) => phCaptures.push({ event, props }),
    stopSessionRecording: () => phLifecycle.push(["stopSessionRecording"]),
    opt_out_capturing: () => phLifecycle.push(["opt_out_capturing"]),
  };
  browser.appendedScripts.find((n) => n.src.endsWith("/static/array.js")).onload();
  assert.equal(phCaptures.length, 0, "does not duplicate $pageview already sent cookieless on the same route");

  browser.win.location = new URL("https://skysay.ai/docs/quickstart");
  controller.trackRoute("/docs/quickstart");
  assert.equal(phCaptures.length, 2);
  assert.equal(phCaptures[0].event, "$pageview");
  assert.equal(phCaptures[0].props.site_surface, "docs");
  assert.equal(phCaptures[0].props.docs_section, "get-started");
  assert.equal(phCaptures[1].event, "docs_page_viewed");
  assert.equal(phCaptures[1].props.docs_section, "get-started");

  const gaPageViews = browser.win.dataLayer.map((e) => Array.from(e)).filter((e) => e[0] === "event" && e[1] === "page_view");
  assert.equal(gaPageViews.length, 2);
  assert.equal(gaPageViews[1][2].page_path, "/docs/quickstart");
  assert.equal(gaPageViews[1][2].content_group, "docs");

  // 3. Withdraw consent: revokes GA4 consent, stops PostHog, clears cookies/storage.
  browser.localStorage.setItem(`ph_${PRODUCTION_POSTHOG_KEY}_posthog`, '{"distinct_id":"abc"}');
  browser.jar.set(`ph_${PRODUCTION_POSTHOG_KEY}_posthog`, "1");
  browser.jar.set("_ga", "1");
  persistAnalyticsConsent(browser.localStorage, ANALYTICS_DENIED);
  controller.syncConsent(ANALYTICS_DENIED, { withdrawn: true });

  assert.equal(browser.localStorage.getItem(ANALYTICS_CONSENT_STORAGE_KEY), ANALYTICS_DENIED);
  assert.equal(browser.localStorage.getItem(`ph_${PRODUCTION_POSTHOG_KEY}_posthog`), null);
  assert.deepEqual([...browser.jar.keys()], ["SKYSAY_LOCALE"]);
  assert.ok(phLifecycle.some((e) => e[0] === "stopSessionRecording"));
  assert.ok(phLifecycle.some((e) => e[0] === "opt_out_capturing"));
});
