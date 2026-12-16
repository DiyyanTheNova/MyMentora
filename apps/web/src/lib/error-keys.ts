// ---- Path: apps/web/src/lib/error-keys.ts ----
/** Normalizes legacy `errors.<code>` keys from API payloads to `error.<code>` used by i18n dictionaries. */
export function normalizeErrorKey(key: string): string {
  return key.startsWith("errors.") ? `error.${key.slice("errors.".length)}` : key;
}
