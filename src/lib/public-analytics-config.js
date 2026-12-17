// Public browser analytics identifiers for skysay.ai, matching
// deploy/public-build-args.json in skysay/skysay. Write-only browser ingestion
// IDs shipped in public client bundles — not secrets.
export const PRODUCTION_ANALYTICS_HOSTS = new Set(["skysay.ai", "www.skysay.ai"]);
export const PRODUCTION_POSTHOG_KEY = "phc_AHSptVxRJf58n7rciWojfUfNE2kqaK2DEnay42AZxE4d";
export const PRODUCTION_POSTHOG_HOST = "https://t.skysay.ai";
export const PRODUCTION_GA_ID = "G-LPWTESNB7V";
