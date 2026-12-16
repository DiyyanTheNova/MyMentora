// ---- Path: apps/web/src/lib/i18n/LocaleProvider.tsx ----
"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { normalizeErrorKey } from "../error-keys";
import { loadPrefs, savePrefs } from "../prefs";
import { bn } from "./bn";
import { en, type StringKey } from "./en";

export type UiLocale = "en" | "bn";

type LocaleContextValue = {
  locale: UiLocale;
  setLocale: (loc: UiLocale) => void;
  t: (key: StringKey, vars?: Record<string, string | number>) => string;
  tr: (key: string) => string;
};

function interpolate(str: string, vars?: Record<string, string | number>): string {
  if (!vars) return str;
  return str.replace(/\{(\w+)\}/g, (_m, k: string) =>
    String(Object.prototype.hasOwnProperty.call(vars, k) ? vars[k] : ""),
  );
}

const DEFAULT_CTX: LocaleContextValue = {
  locale: "en",
  setLocale: () => undefined,
  t: (key, vars) => interpolate(en[key], vars),
  tr: (key) => (en as Record<string, string>)[normalizeErrorKey(key)] ?? en["error.generic"],
};

const LocaleContext = createContext<LocaleContextValue>(DEFAULT_CTX);

export function LocaleProvider({ children }: { children: ReactNode }) {
  // Always start at "en" so SSR and initial client hydration match with 0 warnings.
  const [locale, setLocaleState] = useState<UiLocale>("en");

  useEffect(() => {
    const saved = loadPrefs().uiLocale;
    if (saved !== "en") {
      setLocaleState(saved);
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    if (locale === "bn") {
      document.documentElement.style.fontFamily =
        '"Hind Siliguri", "Figtree", ui-sans-serif, system-ui, sans-serif';
    } else {
      document.documentElement.style.fontFamily = "";
    }
  }, [locale]);

  const setLocale = useCallback((next: UiLocale) => {
    setLocaleState(next);
    const cur = loadPrefs();
    savePrefs({ ...cur, uiLocale: next });
  }, []);

  const value = useMemo<LocaleContextValue>(() => {
    const dict = locale === "bn" ? bn : en;
    const t = (key: StringKey, vars?: Record<string, string | number>): string =>
      interpolate(dict[key], vars);
    const tr = (key: string): string =>
      (dict as Record<string, string>)[normalizeErrorKey(key)] ?? dict["error.generic"];
    return { locale, setLocale, t, tr };
  }, [locale, setLocale]);

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext);
}
