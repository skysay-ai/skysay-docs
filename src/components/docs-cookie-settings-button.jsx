"use client";

import { OPEN_COOKIE_SETTINGS_EVENT } from "@/lib/site-analytics";

export function DocsCookieSettingsButton() {
  return (
    <button
      className="w-fit cursor-pointer text-left text-xs text-fd-muted-foreground transition-colors hover:text-fd-foreground"
      onClick={() => window.dispatchEvent(new Event(OPEN_COOKIE_SETTINGS_EVENT))}
      type="button"
    >
      Cookie settings
    </button>
  );
}
