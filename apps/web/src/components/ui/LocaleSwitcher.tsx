// ---- Path: apps/web/src/components/ui/LocaleSwitcher.tsx ----
"use client";

import { useLocale } from "@/lib/i18n/LocaleProvider";

export function LocaleSwitcher({ className = "" }: { className?: string }) {
  const { locale, setLocale, t } = useLocale();

  return (
    <div
      role="group"
      aria-label={t("landing.lang.label")}
      className={`inline-flex items-center gap-1 rounded-full border border-ink/20 bg-paper px-2 py-1 ${className}`}
    >
      <button
        type="button"
        onClick={() => setLocale("en")}
        aria-pressed={locale === "en"}
        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors ${
          locale === "en" ? "bg-ink text-white" : "text-[#4A5268] hover:text-ink"
        }`}
      >
        {t("landing.lang.en")}
      </button>
      <span className="text-xs text-ink/25" aria-hidden="true">
        |
      </span>
      <button
        type="button"
        onClick={() => setLocale("bn")}
        aria-pressed={locale === "bn"}
        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors ${
          locale === "bn" ? "bg-ink text-white" : "text-[#4A5268] hover:text-ink"
        }`}
      >
        {t("landing.lang.bn")}
      </button>
    </div>
  );
}
