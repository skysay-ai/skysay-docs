"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";

import {
  ANALYTICS_CONSENT_EVENT,
  ANALYTICS_CONSENT_STORAGE_KEY,
  ANALYTICS_DENIED,
  ANALYTICS_GRANTED,
  OPEN_COOKIE_SETTINGS_EVENT,
  createDocsAnalyticsController,
  persistAnalyticsConsent,
  resolveAnalyticsConfig,
  safeStorage,
  storedAnalyticsConsent,
} from "@/lib/site-analytics";

let inMemoryConsentOverride;

function subscribeConsentStore(callback) {
  const onStorage = (event) => {
    if (event.key && event.key !== ANALYTICS_CONSENT_STORAGE_KEY) return;
    inMemoryConsentOverride = undefined;
    callback();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(ANALYTICS_CONSENT_EVENT, callback);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(ANALYTICS_CONSENT_EVENT, callback);
  };
}

function getClientBannerSnapshot() {
  const config = resolveAnalyticsConfig(window.location.hostname);
  if (!config.enabled) return "hidden";
  if (inMemoryConsentOverride !== undefined) return "decided";
  const stored = storedAnalyticsConsent(safeStorage(window, "localStorage"));
  return stored === null ? "prompt" : "decided";
}

function getServerBannerSnapshot() {
  return "hidden";
}

export function DocsAnalytics() {
  const pathname = usePathname();
  const bannerState = useSyncExternalStore(
    subscribeConsentStore,
    getClientBannerSnapshot,
    getServerBannerSnapshot,
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const controllerRef = useRef(null);

  useEffect(() => {
    const config = resolveAnalyticsConfig(window.location.hostname);
    if (!config.enabled) return;

    const controller = createDocsAnalyticsController({ win: window, config });
    if (!controller.isEnabled) return;
    controllerRef.current = controller;

    const sync = (storageEvent) => {
      if (storageEvent?.key && storageEvent.key !== ANALYTICS_CONSENT_STORAGE_KEY) return;
      const stored = storedAnalyticsConsent(safeStorage(window, "localStorage"));
      const effective = storageEvent ? stored : (inMemoryConsentOverride ?? stored);
      controller.syncConsent(effective, { withdrawn: Boolean(storageEvent && effective !== ANALYTICS_GRANTED) });
    };

    const openSettings = () => setSettingsOpen(true);
    const onPageHide = () => controller.handlePageHide();

    sync();
    window.addEventListener("storage", sync);
    window.addEventListener(OPEN_COOKIE_SETTINGS_EVENT, openSettings);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(OPEN_COOKIE_SETTINGS_EVENT, openSettings);
      window.removeEventListener("pagehide", onPageHide);
      controller.dispose();
      if (controllerRef.current === controller) controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.trackRoute(pathname);
  }, [pathname]);

  const choose = (value) => {
    inMemoryConsentOverride = value;
    persistAnalyticsConsent(safeStorage(window, "localStorage"), value);
    controllerRef.current?.syncConsent(value, { withdrawn: value !== ANALYTICS_GRANTED });
    setSettingsOpen(false);
    window.dispatchEvent(new CustomEvent(ANALYTICS_CONSENT_EVENT, { detail: value }));
  };

  if (bannerState === "hidden" || (bannerState === "decided" && !settingsOpen)) {
    return null;
  }

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-50 px-4 pb-4 sm:px-6"
      role="dialog"
      aria-live="polite"
      aria-label="We use cookies"
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-3 rounded-2xl border border-fd-border bg-fd-card/95 p-4 text-fd-foreground shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-fd-foreground">We use cookies</p>
          <p className="mt-1 text-xs leading-relaxed text-fd-muted-foreground">
            We use optional analytics, including session replay of visible text and ordinary input values on the site
            and in the workspace. Password fields and credentials such as API keys and tokens stay protected. For
            signed-in users, activity is linked to account ID and email. You can accept or decline; this choice only
            affects optional analytics.
          </p>
          <a
            className="mt-1 inline-flex text-xs font-medium text-fd-primary underline underline-offset-4"
            href="/privacy#cookies"
          >
            Read the Cookie Notice
          </a>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            className="inline-flex h-8 items-center justify-center rounded-md border border-fd-border bg-transparent px-3 text-xs font-medium text-fd-foreground transition-colors hover:bg-fd-accent"
            onClick={() => choose(ANALYTICS_DENIED)}
            type="button"
          >
            Decline
          </button>
          <button
            className="inline-flex h-8 items-center justify-center rounded-md bg-fd-primary px-3 text-xs font-medium text-fd-primary-foreground transition-colors hover:opacity-90"
            onClick={() => choose(ANALYTICS_GRANTED)}
            type="button"
          >
            Accept
          </button>
        </div>
      </div>
    </div>
  );
}
