// ---- Path: apps/web/src/lib/i18n/index.ts ----
import { en, type StringKey } from "./en";

export type { StringKey };

export function t(key: StringKey): string {
  return en[key];
}
