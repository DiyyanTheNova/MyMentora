// ---- Path: apps/web/src/lib/utils/cn.ts ----
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}
