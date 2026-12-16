// ---- Path: apps/web/test/i18n-parity.test.ts ----
import { SttMetaSchema } from "@tutor/shared";
import { describe, expect, it } from "vitest";
import { normalizeErrorKey } from "../src/lib/error-keys";
import { bn } from "../src/lib/i18n/bn";
import { en } from "../src/lib/i18n/en";
import { DEFAULT_PREFS, loadPrefs } from "../src/lib/prefs";

function extractPlaceholders(s: string): string[] {
  return [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? "").sort();
}

describe("i18n en / bn parity", () => {
  it("has identical sorted key sets with non-empty values", () => {
    const enKeys = Object.keys(en).sort();
    const bnKeys = Object.keys(bn).sort();
    expect(bnKeys).toEqual(enKeys);

    for (const key of enKeys) {
      const k = key as keyof typeof en;
      expect(en[k].trim().length, `empty en key: ${key}`).toBeGreaterThan(0);
      expect(bn[k].trim().length, `empty bn key: ${key}`).toBeGreaterThan(0);
    }
  });

  it("preserves identical template placeholders between en and bn", () => {
    for (const key of Object.keys(en) as Array<keyof typeof en>) {
      expect(extractPlaceholders(bn[key]), `placeholder mismatch for ${key}`).toEqual(
        extractPlaceholders(en[key]),
      );
    }
  });

  it("defaults prefs uiLocale safely to en when storage is unavailable", () => {
    expect(DEFAULT_PREFS.uiLocale).toBe("en");
    expect(loadPrefs().uiLocale).toBe("en");
  });

  it("normalizes legacy errors.* keys to localized error.* dictionary entries", () => {
    const key = normalizeErrorKey("errors.capacity");
    expect(key).toBe("error.capacity");
    expect(en[key as keyof typeof en].length).toBeGreaterThan(0);
    expect(bn[key as keyof typeof bn].length).toBeGreaterThan(0);
    expect(SttMetaSchema.safeParse({ language: "bn", duration_ms: 1500 }).success).toBe(true);
  });
});
