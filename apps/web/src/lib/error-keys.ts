// ---- Path: apps/web/src/lib/error-keys.ts ----
/** Normalizes legacy `errors.<code>` and `err.<code>` keys from API payloads to `error.<code>` used by i18n dictionaries. */
export function normalizeErrorKey(key: string): string {
  if (key.startsWith("errors.")) return `error.${key.slice("errors.".length)}`;
  if (key.startsWith("err.")) return `error.${key.slice("err.".length)}`;
  return key;
}
