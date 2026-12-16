// ---- Path: apps/web/src/components/layout/LessonTopBar.tsx ----
"use client";
import Link from "next/link";
import { X } from "lucide-react";
import { TOKENS } from "@tutor/shared";
import { BrandLogo } from "../brand/BrandLogo";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import { FONT_DISPLAY, FONT_UI } from "../../lib/board-style";

export function LessonTopBar({
  title,
  modeLabel,
  slideLabel,
  rate,
  onCycleRate,
}: {
  title: string;
  modeLabel: string;
  slideLabel: string;
  rate: number;
  onCycleRate: () => void;
}) {
  const { t } = useLocale();
  return (
    <header className="flex items-center gap-3 border-b px-3 py-2.5 sm:px-5" style={{ borderColor: TOKENS.border, background: TOKENS.card }}>
      <Link href="/" aria-label={t("brand.name")} className="flex shrink-0 items-center outline-current focus-visible:outline-2 focus-visible:outline-offset-2">
        <span className="sm:hidden">
          <BrandLogo size="sm" variant="mark" />
        </span>
        <span className="hidden sm:inline-flex">
          <BrandLogo size="sm" variant="full" />
        </span>
      </Link>
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-semibold leading-tight" style={{ fontFamily: FONT_DISPLAY, color: TOKENS.ink }}>
          {title}
        </p>
        <p className="truncate text-xs" style={{ fontFamily: FONT_UI, color: TOKENS.inkMuted }}>
          {`${modeLabel} · ${slideLabel}`}
        </p>
      </div>
      <button
        type="button"
        onClick={onCycleRate}
        aria-label={`${t("top.speed")}: ${rate}×`}
        className="min-h-11 min-w-11 rounded-full border px-3 text-sm font-semibold outline-current focus-visible:outline-2 focus-visible:outline-offset-2"
        style={{ borderColor: TOKENS.border, background: TOKENS.paper, color: TOKENS.ink, fontFamily: FONT_UI }}
      >
        {`${rate}×`}
      </button>
      <Link
        href="/new"
        aria-label={t("top.leave")}
        className="grid h-11 w-11 place-items-center rounded-full border outline-current focus-visible:outline-2 focus-visible:outline-offset-2"
        style={{ borderColor: TOKENS.border, color: TOKENS.ink }}
      >
        <X size={18} aria-hidden />
      </Link>
    </header>
  );
}
