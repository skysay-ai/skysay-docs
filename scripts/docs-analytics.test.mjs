import assert from "node:assert/strict";
import test from "node:test";

import {
  ANALYTICS_CONSENT_STORAGE_KEY,
  ANALYTICS_DENIED,
  ANALYTICS_GRANTED,
  POSTHOG_COOKIELESS_DISTINCT_ID,
  cleanChannelTag,
  createDocsAnalyticsController,
  docsSurfaceMetadata,
  persistAnalyticsConsent,
  resolveAnalyticsConfig,
  safeStorage,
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
  session = {},
  cookies = [],
} = {}) {
  const localStorage = new MemoryStorage(local);
  const sessionStorage = new MemoryStorage(session);
  const jar = new Map(cookies.map((name) => [name, "1"]));
  const fetches = [];
  const beacons = [];
  const appendedScripts = [];
  const removedScripts = [];
  const doc = {
    referrer,
    location: new URL(url),
    get cookie() {
      return [...jar.keys()].map((name) => `${name}=1`).join("; ");
    },
    set cookie(value) {
      if (/Max-Age=0/.test(value)) jar.delete(value.split("=", 1)[0]);
    },
    createElement: (tag) => {
      const node = {
        tagName: tag.toUpperCase(),
        async: false,
        src: "",
        onload: null,
        onerror: null,
        remove: () => removedScripts.push(node),
      };
      return node;
    },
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
  return { win, doc, localStorage, sessionStorage, jar, fetches, beacons, appendedScripts, removedScripts };
}

test("resolveAnalyticsConfig gates production defaults to skysay.ai and resolves overrides per field", () => {
  assert.deepEqual(resolveAnalyticsConfig("localhost", {}), {
    enabled: false,
    posthogKey: "",
    posthogHost: "",
    gaId: "",
  });
  assert.deepEqual(resolveAnalyticsConfig("127.0.0.1", { posthogHost: "http://127.0.0.1:4100" }), {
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
  assert.deepEqual(resolveAnalyticsConfig("skysay.ai", { posthogHost: "https://custom.skysay.ai/ignored" }), {
    enabled: true,
    posthogKey: PRODUCTION_POSTHOG_KEY,
    posthogHost: "https://custom.skysay.ai",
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

test("docsSurfaceMetadata maps known docs routes and drops unknown PII-bearing paths", () => {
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
  assert.deepEqual(docsSurfaceMetadata("/docs/alice@example.test"), {
    site_surface: "docs",
    docs_section: "docs",
    pathname: "/docs",
  });
  assert.deepEqual(docsSurfaceMetadata("/blog/launch"), {
    site_surface: "blog",
    pathname: "/blog/launch",
  });
  assert.deepEqual(docsSurfaceMetadata("/blog/alice@example.test"), {
    site_surface: "blog",
    pathname: "/blog",
  });
});

test("cleanChannelTag normalizes Unicode and rejects emails, phones, URLs, and credentials", () => {
  assert.equal(cleanChannelTag("github"), "github");
  assert.equal(cleanChannelTag("chatgpt.com"), "chatgpt.com");
  for (const bad of [
    "alice@example.test",
    "alice＠example.test",
    "alice%40example.test",
    "alice%2540example.test",
    "०५०१२३४५६७",
    "202-555-0123",
    "token=private-value",
    "promo-sky_abcdefghijk",
    "https://example.test/?token=private",
  ]) {
    assert.equal(cleanChannelTag(bad), null, bad);
  }
  const throwingWin = {};
  Object.defineProperty(throwingWin, "localStorage", {
    get() {
      throw new Error("SecurityError");
    },
  });
  assert.equal(safeStorage(throwingWin, "localStorage"), null);
});

test("docs analytics runs cookieless with credential-free fetch, upgrades with full GA/replay controls, and cleans up completely", () => {
  const browser = createFakeBrowser({
    cookies: ["SKYSAY_LOCALE", "_ga", "_ga_STALE", "_gat", "_gac_gb_1", `ph_${PRODUCTION_POSTHOG_KEY}_posthog`],
    local: { _ga_saved: "1", _gat_gtag_1: "1", _gac_gb_1: "1", [`ph_${PRODUCTION_POSTHOG_KEY}_posthog`]: '{"distinct_id":"stale"}' },
    session: { _ga_session: "1" },
  });
  const config = resolveAnalyticsConfig("skysay.ai", {});
  const controller = createDocsAnalyticsController({ win: browser.win, config });

  // 1. Pre-consent cookieless load sweeps both PostHog and GA (_ga*, _gat, _gac_*) artifacts and suppresses Referer.
  controller.syncConsent(null);
  assert.equal(browser.appendedScripts.length, 0);
  assert.equal(browser.localStorage.writes.length, 0);
  assert.deepEqual([...browser.jar.keys()], ["SKYSAY_LOCALE"]);
  assert.equal(browser.localStorage.getItem("_ga_saved"), null);
  assert.equal(browser.localStorage.getItem("_gat_gtag_1"), null);
  assert.equal(browser.localStorage.getItem("_gac_gb_1"), null);
  assert.equal(browser.sessionStorage.getItem("_ga_session"), null);
  assert.equal(browser.win[`ga-disable-${PRODUCTION_GA_ID}`], true);
  assert.equal(browser.fetches.length, 2, "$pageview and docs_page_viewed");
  assert.equal(browser.fetches[0].init.credentials, "omit");
  assert.equal(browser.fetches[0].init.referrerPolicy, "no-referrer");

  const pv = JSON.parse(browser.fetches[0].init.body);
  assert.equal(pv.event, "$pageview");
  assert.equal(pv.distinct_id, POSTHOG_COOKIELESS_DISTINCT_ID);
  assert.equal(pv.properties.$cookieless_mode, true);
  assert.equal(pv.properties.site_surface, "docs");
  assert.equal(pv.properties.docs_section, "release-log");
  assert.equal(pv.properties.$current_url, "https://skysay.ai/docs/changelog?utm_source=github&utm_medium=referral");
  assert.equal(pv.properties.$referrer, "https://github.com");

  controller.handlePageHide();
  assert.equal(browser.beacons.length, 0, "cookieless $pageleave never uses sendBeacon");
  assert.equal(browser.fetches.length, 3);
  assert.equal(browser.fetches[2].init.credentials, "omit");
  assert.equal(browser.fetches[2].init.keepalive, true);
  assert.equal(JSON.parse(browser.fetches[2].init.body).event, "$pageleave");

  // 2. Grant consent -> GA4 Consent Mode v2 with site_surface + docs_section + content_group, plus PostHog array.js.
  assert.equal(persistAnalyticsConsent(browser.localStorage, ANALYTICS_GRANTED), true);
  assert.equal(storedAnalyticsConsent(browser.localStorage), ANALYTICS_GRANTED);
  controller.syncConsent(ANALYTICS_GRANTED);

  assert.equal(browser.win[`ga-disable-${PRODUCTION_GA_ID}`], false);
  const gaScript = browser.appendedScripts.find((n) => n.src.includes("googletagmanager.com"));
  const phScript = browser.appendedScripts.find((n) => n.src.endsWith("/static/array.js"));
  assert.equal(gaScript.referrerPolicy, "no-referrer", "GA script suppresses Referer");
  assert.equal(phScript.referrerPolicy, "no-referrer", "PostHog script suppresses Referer");
  gaScript.onload();
  assert.ok(
    browser.win.dataLayer.every((entry) => Object.prototype.toString.call(entry) === "[object Arguments]"),
    "gtag pushes genuine Arguments objects",
  );
  const dl = browser.win.dataLayer.map((e) => Array.from(e));
  const gaPv = dl.find((e) => e[0] === "event" && e[1] === "page_view");
  assert.equal(gaPv[2].content_group, "docs");
  assert.equal(gaPv[2].site_surface, "docs");
  assert.equal(gaPv[2].docs_section, "release-log");
  assert.equal(gaPv[2].page_location, "https://skysay.ai/docs/changelog");
  assert.equal(gaPv[2].page_referrer, "https://github.com");

  // Navigate while PostHog array.js is still loading -> all queued routes flush in order WITH distinct metadata through before_send.
  browser.win.location = new URL("https://skysay.ai/docs/rest-endpoints");
  controller.trackRoute("/docs/rest-endpoints");
  browser.win.location = new URL("https://skysay.ai/docs/quickstart");
  controller.trackRoute("/docs/quickstart");

  // Simulate PostHog array.js loading: execute real before_send inside capture AND realistic RetryQueue failure callback.
  const phCaptures = [];
  const phLifecycle = [];
  const sentWireRequests = [];
  const inFlightFailures = [];
  let initOpts = null;
  const queuedBatches = [{ url: "/e/" }];
  const retryQueue = {
    _queue: [{ requestOptions: { url: "/e/", data: { event: "stale" } } }],
    _isPolling: true,
    _poller: undefined,
    retriableRequest(reqOpts) {
      const { retriesPerformedSoFar = 0, ...options } = reqOpts;
      sentWireRequests.push(options);
      inFlightFailures.push(() => {
        this._enqueue({ retriesPerformedSoFar, ...options });
      });
    },
    _enqueue(reqOpts) {
      this._queue.push({ retryAt: 0, requestOptions: { ...reqOpts, retriesPerformedSoFar: (reqOpts.retriesPerformedSoFar || 0) + 1 } });
      this._isPolling = true;
    },
    _flush() {
      const batch = this._queue.splice(0);
      for (const item of batch) this.retriableRequest(item.requestOptions);
    },
    unload() {
      const batch = this._queue.splice(0);
      for (const item of batch) browser.win.posthog._send_request({ ...item.requestOptions, transport: "sendBeacon" });
    },
  };
  browser.win.posthog = {
    _requestQueue: {
      _queue: queuedBatches,
      _isPaused: false,
      _clearFlushTimeout: () => phLifecycle.push("clearFlush"),
      enqueue: (req) => queuedBatches.push(req),
      _flush: () => {
        const items = queuedBatches.splice(0);
        for (const item of items) browser.win.posthog._send_retriable_request(item);
      },
      unload: () => {
        const items = queuedBatches.splice(0);
        for (const item of items) browser.win.posthog._send_retriable_request(item, "sendBeacon");
      },
    },
    _retryQueue: retryQueue,
    _send_request: (opts) => sentWireRequests.push(opts),
    _send_retriable_request: (opts, transport) => retryQueue.retriableRequest(opts, transport),
    init: (_key, opts) => {
      initOpts = opts;
      phLifecycle.push("init");
      opts.loaded?.(browser.win.posthog);
    },
    opt_in_capturing: () => phLifecycle.push("opt_in_capturing"),
    opt_out_capturing: () => phLifecycle.push("opt_out_capturing"),
    reset: (resetDevice) => phLifecycle.push(`reset:${String(resetDevice)}`),
    capture: (event, props) => {
      const filtered = initOpts.before_send({ event, properties: props });
      if (filtered) phCaptures.push({ event: filtered.event, props: filtered.properties });
    },
    stopSessionRecording: () => phLifecycle.push("stopSessionRecording"),
    startSessionRecording: () => phLifecycle.push("startSessionRecording"),
  };
  phScript.onload();
  assert.equal(initOpts.opt_out_capturing_by_default, true);
  assert.equal(initOpts.opt_out_persistence_by_default, true);
  assert.equal(initOpts.save_campaign_params, false);
  assert.equal(initOpts.save_referrer, false);
  assert.equal(initOpts.disable_compression, true);
  assert.equal(initOpts.disable_beacon, true);
  assert.equal(initOpts.__preview_disable_beacon, true);
  assert.equal(initOpts.fetch_options.referrerPolicy, "no-referrer");
  const depScript = initOpts.prepare_external_dependency_script({ src: "https://t.skysay.ai/static/recorder.js" });
  assert.equal(depScript.referrerPolicy, "no-referrer");
  assert.equal(initOpts.session_recording.compress_events, false);
  assert.equal(initOpts.session_recording.maskAllInputs, true);
  assert.match(initOpts.session_recording.blockSelector, /data-replay-credential/);

  // Queued routes flushed through before_send preserve each route's distinct pathname, URL, and docs_section.
  const pvEvents = phCaptures.filter((c) => c.event === "$pageview");
  assert.deepEqual(
    pvEvents.map((c) => [c.props.$pathname, c.props.$current_url, c.props.docs_section]),
    [
      ["/docs/changelog", "https://skysay.ai/docs/changelog", "release-log"],
      ["/docs/rest-endpoints", "https://skysay.ai/docs/rest-endpoints", "api-reference"],
      ["/docs/quickstart", "https://skysay.ai/docs/quickstart", "get-started"],
    ],
  );
  const docsEvents = phCaptures.filter((c) => c.event === "docs_page_viewed");
  assert.deepEqual(
    docsEvents.map((c) => [c.props.path, c.props.$pathname, c.props.docs_section]),
    [
      ["/docs/changelog", "/docs/changelog", "release-log"],
      ["/docs/rest-endpoints", "/docs/rest-endpoints", "api-reference"],
      ["/docs/quickstart", "/docs/quickstart", "get-started"],
    ],
  );

  // Start an in-flight consented request before withdrawal.
  browser.win.posthog._send_retriable_request({ url: "/e/", data: { event: "$pageview", distinct_id: "user-1" } });
  assert.equal(sentWireRequests.length, 1);

  const redacted = initOpts.before_send({
    event: "$autocapture",
    $set_once: {
      $initial_utm_source: "alice@example.test",
      $initial_utm_medium: "referral",
      $initial_gclid: "Cj0KCQiA-raw-click-id",
      $initial_url: "https://skysay.ai/docs/alice@example.test?token=canary",
    },
    properties: {
      $el_text: "sky_canary_secret_1234",
      $elements: [{ attr__href: "/docs/sky_path_secret_1234?token=canary" }],
      utm_source: "Ab9kLm2pQr7sTu4vWx8yZ0",
      $session_entry_utm_source: "deadbeef1234567890abcdef",
      $session_entry_url: "https://skysay.ai/docs/alice@example.test?utm_source=x",
      $session_entry_pathname: "/docs/alice@example.test",
      utm_medium: "referral",
      gclid: "Cj0KCQiA-raw-click-id",
      $session_entry_gclid: "Cj0KCQiA-raw-click-id",
      $set_once: { $initial_utm_source: "Ab9kLm2pQr7sTu4vWx8yZ0", $initial_utm_medium: "referral" },
    },
  });
  assert.equal(redacted.$set_once.$initial_utm_source, undefined, "top-level $set_once email UTM stripped");
  assert.equal(redacted.$set_once.$initial_utm_medium, "referral");
  assert.equal(redacted.$set_once.$initial_gclid, undefined);
  assert.equal(redacted.$set_once.$initial_url, "https://skysay.ai/docs");
  assert.equal(redacted.properties.$el_text, "[redacted]");
  assert.equal(redacted.properties.$elements[0].attr__href, "/docs/[redacted]");
  assert.equal(redacted.properties.$referrer, "https://github.com");
  assert.equal(redacted.properties.utm_source, undefined, "opaque credential in SDK utm_source stripped");
  assert.equal(redacted.properties.$session_entry_utm_source, undefined, "opaque credential in $session_entry_utm_source stripped");
  assert.equal(redacted.properties.$session_entry_url, "https://skysay.ai/docs", "unknown PII-bearing entry URL collapsed to allowlist");
  assert.equal(redacted.properties.$session_entry_pathname, "/docs", "unknown PII-bearing entry pathname collapsed to allowlist");
  assert.equal(redacted.properties.utm_medium, "referral", "valid utm_medium preserved");
  assert.equal(redacted.properties.gclid, undefined, "raw click ID stripped");
  assert.equal(redacted.properties.$session_entry_gclid, undefined);
  assert.equal(redacted.properties.$set_once.$initial_utm_source, undefined);
  assert.equal(redacted.properties.$set_once.$initial_utm_medium, "referral");
  const syntheticJsonVal = ["opaque", "json", "fixture", "999"].join("-");
  const syntheticFieldVal = ["opaque", "field", "fixture", "888"].join("-");
  const scrubbedSnap = initOpts.before_send({
    event: "$snapshot",
    properties: {
      $snapshot_data: [
        {
          type: 4,
          data: {
            href: "https://skysay.ai/keys/sky_snap_1234?x=1",
            text: JSON.stringify({ token: syntheticJsonVal }),
            token: syntheticFieldVal,
          },
        },
      ],
    },
  });
  assert.equal(scrubbedSnap.properties.$snapshot_data[0].data.href, "https://skysay.ai/keys/[redacted]");
  assert.equal(scrubbedSnap.properties.$snapshot_data[0].data.text, '{"token":"[redacted]"}');
  assert.equal(scrubbedSnap.properties.$snapshot_data[0].data.token, "[redacted]");
  assert.equal(
    initOpts.before_send({ event: "$snapshot", properties: { $snapshot_data: [{ cv: "2024-10", type: 2, data: "packed" }] } }),
    null,
  );

  // 3. Withdraw -> disables GA, discards queued PostHog batches, wipes cookies + localStorage + sessionStorage (_ga*, _gat, _gac_*).
  browser.localStorage.setItem(`ph_${PRODUCTION_POSTHOG_KEY}_posthog`, '{"distinct_id":"abc"}');
  browser.localStorage.setItem("_ga_saved", "1");
  browser.localStorage.setItem("_gat_gtag_1", "1");
  browser.localStorage.setItem("_gac_gb_1", "1");
  browser.sessionStorage.setItem("_ga_session", "1");
  browser.jar.set(`ph_${PRODUCTION_POSTHOG_KEY}_posthog`, "1");
  browser.jar.set("_ga", "1");
  browser.jar.set("_gat", "1");
  persistAnalyticsConsent(browser.localStorage, ANALYTICS_DENIED);
  controller.syncConsent(ANALYTICS_DENIED, { withdrawn: true });

  assert.equal(browser.win[`ga-disable-${PRODUCTION_GA_ID}`], true);
  assert.equal(queuedBatches.length, 0);
  assert.equal(browser.win.posthog._retryQueue._queue.length, 0);

  // Late failure of an in-flight request after withdrawal must not repopulate retries or resend.
  sentWireRequests.length = 0;
  inFlightFailures[0]();
  retryQueue._flush();
  retryQueue.unload();
  assert.equal(retryQueue._queue.length, 0);
  assert.equal(retryQueue._isPolling, false);
  assert.equal(sentWireRequests.length, 0);

  assert.equal(browser.localStorage.getItem(ANALYTICS_CONSENT_STORAGE_KEY), ANALYTICS_DENIED);
  assert.equal(browser.localStorage.getItem(`ph_${PRODUCTION_POSTHOG_KEY}_posthog`), null);
  assert.equal(browser.localStorage.getItem("_ga_saved"), null);
  assert.equal(browser.localStorage.getItem("_gat_gtag_1"), null);
  assert.equal(browser.localStorage.getItem("_gac_gb_1"), null);
  assert.equal(browser.sessionStorage.getItem("_ga_session"), null);
  assert.deepEqual([...browser.jar.keys()], ["SKYSAY_LOCALE"]);
  assert.ok(phLifecycle.includes("stopSessionRecording"));
  assert.ok(phLifecycle.includes("reset:true"));
  assert.ok(phLifecycle.includes("opt_out_capturing"));

  // 4. Regrant restarts replay, re-enables GA, and captures a fresh consented pageview on the same route,
  // while pre-withdrawal in-flight failures still cannot re-enqueue stale payloads.
  phLifecycle.length = 0;
  phCaptures.length = 0;
  persistAnalyticsConsent(browser.localStorage, ANALYTICS_GRANTED);
  controller.syncConsent(ANALYTICS_GRANTED);
  inFlightFailures[0]();
  assert.equal(retryQueue._queue.length, 0);
  assert.equal(browser.win[`ga-disable-${PRODUCTION_GA_ID}`], false);
  assert.ok(phLifecycle.includes("opt_in_capturing"));
  assert.ok(phLifecycle.includes("startSessionRecording"));
  assert.ok(phCaptures.some((c) => c.event === "$pageview" && c.props.$pathname === "/docs/quickstart"));
});

test("docs analytics stays withdrawn when localStorage write fails before PostHog/GA scripts finish loading", () => {
  const browser = createFakeBrowser({ local: { [ANALYTICS_CONSENT_STORAGE_KEY]: ANALYTICS_GRANTED } });
  // Simulate read-only/failing storage where setItem and removeItem throw while getItem retains stale grant.
  browser.localStorage.setItem = () => {
    throw new Error("QuotaExceededError");
  };
  browser.localStorage.removeItem = () => {
    throw new Error("SecurityError");
  };
  const config = resolveAnalyticsConfig("skysay.ai", {});
  const controller = createDocsAnalyticsController({ win: browser.win, config });

  controller.syncConsent(ANALYTICS_GRANTED);
  assert.equal(persistAnalyticsConsent(browser.localStorage, ANALYTICS_DENIED), false);
  controller.syncConsent(ANALYTICS_DENIED, { withdrawn: true });

  let phInitCalled = false;
  browser.win.posthog = {
    init: () => {
      phInitCalled = true;
    },
  };
  const phScript = browser.appendedScripts.find((n) => n.src.endsWith("/static/array.js"));
  phScript.onload();
  assert.equal(phInitCalled, false, "withdrawn state stays authoritative when persistence fails");
  assert.equal(browser.win[`ga-disable-${PRODUCTION_GA_ID}`], true);
});

test("docs analytics blocks stale retries across withdraw -> regrant -> failure -> unload on minified PostHog bundle shape and disposes obsolete controllers", () => {
  const browser = createFakeBrowser({ local: { [ANALYTICS_CONSENT_STORAGE_KEY]: ANALYTICS_GRANTED } });
  const config = resolveAnalyticsConfig("skysay.ai", {});

  // 1. Disposing an obsolete controller invalidates its pending array.js load callback even when storage fails.
  const staleController = createDocsAnalyticsController({ win: browser.win, config });
  staleController.syncConsent(ANALYTICS_GRANTED);
  const firstScript = browser.appendedScripts.find((n) => n.src.endsWith("/static/array.js"));
  staleController.dispose();
  let staleInitCount = 0;
  browser.win.posthog = {
    init: () => {
      staleInitCount += 1;
    },
  };
  firstScript.onload?.();
  assert.equal(staleInitCount, 0, "disposed controller must not initialize PostHog");

  // 2. Active controller guards Terser-mangled PostHog RetryQueue (Dc/js) at unload & final transport boundary.
  const activeBrowser = createFakeBrowser({ local: { [ANALYTICS_CONSENT_STORAGE_KEY]: ANALYTICS_GRANTED } });
  const activeController = createDocsAnalyticsController({ win: activeBrowser.win, config });
  activeController.syncConsent(ANALYTICS_GRANTED);
  const wireSent = [];
  const inFlightFailures = [];
  const mangledRetryQueue = {
    Dc: [],
    retriableRequest(reqOpts) {
      const { retriesPerformedSoFar = 0, ...options } = reqOpts;
      if (activeBrowser.win.posthog.rateLimiter.isServerRateLimited(options.batchKey)) return;
      wireSent.push(options);
      inFlightFailures.push(() => {
        this.Dc.push({ retryAt: 0, requestOptions: { retriesPerformedSoFar: retriesPerformedSoFar + 1, ...options } });
      });
    },
    resume() {},
    unload() {
      for (const item of this.Dc) {
        activeBrowser.win.posthog._send_request({ ...item.requestOptions, transport: "sendBeacon" });
      }
      this.Dc = [];
    },
  };
  activeBrowser.win.posthog = {
    Sd: mangledRetryQueue,
    rateLimiter: { isServerRateLimited: () => false },
    _send_request(opts) {
      if (this.rateLimiter.isServerRateLimited(opts.batchKey)) return;
      wireSent.push(opts);
    },
    init: (_k, opts) => opts.loaded?.(activeBrowser.win.posthog),
    opt_in_capturing: () => {},
    opt_out_capturing: () => {},
    stopSessionRecording: () => {},
    startSessionRecording: () => {},
    capture: () => {},
  };
  activeBrowser.appendedScripts.find((n) => n.src.endsWith("/static/array.js")).onload();

  mangledRetryQueue.retriableRequest({ url: "/e/", data: { event: "$pageview", distinct_id: "old-id" } });
  assert.equal(wireSent.length, 1);
  persistAnalyticsConsent(activeBrowser.localStorage, ANALYTICS_DENIED);
  activeController.syncConsent(ANALYTICS_DENIED, { withdrawn: true });
  persistAnalyticsConsent(activeBrowser.localStorage, ANALYTICS_GRANTED);
  activeController.syncConsent(ANALYTICS_GRANTED);

  wireSent.length = 0;
  inFlightFailures[0]();
  assert.equal(mangledRetryQueue.Dc.length, 1);
  mangledRetryQueue.unload();
  assert.equal(wireSent.length, 0, "stale pre-withdrawal payload rejected on unload after regrant");

  // 3. Opaque generated tokens are stripped from cookieless UTMs while normal sources pass.
  assert.equal(cleanChannelTag("Ab9kLm2pQr7sTu4vWx8yZ0"), null);
  assert.equal(cleanChannelTag("deadbeef1234567890abcdef"), null);
  assert.equal(cleanChannelTag("550e8400-e29b-41d4-a716-446655440000"), null);
  assert.equal(cleanChannelTag("email_newsletter_2026"), "email_newsletter_2026");

  // 4. Remounting a new controller against an already-initialized PostHog singleton (where init() is a no-op) keeps capturing events.
  const remountBrowser = createFakeBrowser({ local: { [ANALYTICS_CONSENT_STORAGE_KEY]: ANALYTICS_GRANTED } });
  let registeredBeforeSend = null;
  let initCalls = 0;
  const remountCaptured = [];
  remountBrowser.win.posthog = {
    init: (_k, opts) => {
      initCalls += 1;
      if (initCalls === 1) registeredBeforeSend = opts.before_send;
    },
    opt_in_capturing: () => {},
    capture: (event, props) => {
      const out = registeredBeforeSend?.({ event, properties: props });
      if (out) remountCaptured.push(out);
    },
  };
  const c1 = createDocsAnalyticsController({ win: remountBrowser.win, config });
  c1.syncConsent(ANALYTICS_GRANTED);
  assert.equal(initCalls, 1);
  assert.equal(remountCaptured.filter((e) => e.event === "$pageview").length, 1);

  c1.dispose();
  assert.equal(registeredBeforeSend({ event: "$pageview", properties: {} }), null, "disposed controller suppresses events");

  const c2 = createDocsAnalyticsController({ win: remountBrowser.win, config });
  c2.syncConsent(ANALYTICS_GRANTED);
  remountBrowser.win.location = new URL("https://skysay.ai/docs/quickstart");
  c2.trackRoute("/docs/quickstart");
  assert.ok(
    remountCaptured.some((e) => e.event === "$pageview" && e.properties.$pathname === "/docs/quickstart"),
    "remounted controller captures events through the existing PostHog singleton's before_send",
  );
});

test("docs analytics cancels pending GA script and queued grant commands if withdrawn before gtag/js loads", () => {
  const browser = createFakeBrowser({ local: { skysay_cookie_consent: ANALYTICS_GRANTED } });
  const config = resolveAnalyticsConfig("skysay.ai", {});
  const controller = createDocsAnalyticsController({ win: browser.win, config });

  controller.syncConsent(ANALYTICS_GRANTED);
  persistAnalyticsConsent(browser.localStorage, ANALYTICS_DENIED);
  controller.syncConsent(ANALYTICS_DENIED, { withdrawn: true });

  assert.equal(browser.win[`ga-disable-${PRODUCTION_GA_ID}`], true);
  assert.equal(browser.removedScripts.length, 1);
  const dl = browser.win.dataLayer.map((e) => Array.from(e));
  assert.equal(dl.some((e) => e[0] === "config" || e[0] === "event"), false);
  assert.equal(
    dl.some((e) => e[0] === "consent" && e[1] === "update" && e[2]?.analytics_storage === "granted"),
    false,
  );
});
