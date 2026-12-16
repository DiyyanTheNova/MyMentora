// ---- Path: apps/web/src/lib/tts/plan.ts ----
import type { Language } from "@tutor/shared";
import type { TierCaps, TierName, TierPref } from "./types";

const CPS: Record<Language, number> = { en: 16, bn: 14, banglish: 14 };

export const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** chars / cps / rate, in ms (unclamped). Used for estimated progress and the watchdog. */
export function estimateRawMs(text: string, lang: Language, rate: number): number {
  return (text.length / CPS[lang] / Math.max(0.1, rate)) * 1000;
}

/** Caption-timer duration: clamp(chars / cps / rate, 2 s, 25 s). */
export function captionDurationMs(text: string, lang: Language, rate: number): number {
  return clamp(estimateRawMs(text, lang, rate), 2000, 25_000);
}

/** Watchdog: force `ended` at 1.5 × estimate + 3 s (R-05). */
export function watchdogMs(text: string, lang: Language, rate: number): number {
  return 1.5 * estimateRawMs(text, lang, rate) + 3000;
}

/**
 * Preferred tier first, then the remaining AVAILABLE tiers, then the caption timer (always last).
 * Kokoro has no Bangla voice, so it is English-only.
 */
export function planTiers(pref: TierPref, lang: Language, caps: TierCaps): TierName[] {
  const order: TierPref[] = [pref, "browser", "server", "kokoro"];
  const seen = new Set<TierPref>();
  const plan: TierName[] = [];
  for (const t of order) {
    if (seen.has(t)) continue;
    seen.add(t);
    if (!caps[t]) continue;
    if (t === "kokoro" && lang !== "en") continue;
    plan.push(t);
  }
  plan.push("caption");
  return plan;
}
