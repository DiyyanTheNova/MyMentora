// ---- Path: apps/web/src/components/layout/SlideNav.tsx ----
"use client";
import { useEffect, useRef } from "react";
import { TOKENS } from "@tutor/shared";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import { FONT_UI } from "../../lib/board-style";

/** Slide pills. `disabled` mirrors R-09 (navigation only in TEACHING / PAUSED / COMPLETED). */
export function SlideNav({
  slides,
  current,
  disabled,
  onSelect,
}: {
  slides: ReadonlyArray<{ id: string; title: string }>;
  current: number;
  disabled: boolean;
  onSelect: (index: number) => void;
}) {
  const { t } = useLocale();
  const activeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ inline: "center", block: "nearest" });
  }, [current]);
  return (
    <nav aria-label={t("nav.label")} className="flex gap-2 overflow-x-auto border-b px-3 py-2 sm:px-5" style={{ borderColor: TOKENS.border, background: TOKENS.paper }}>
      {slides.map((s, i) => {
        const active = i === current;
        return (
          <button
            key={s.id}
            ref={active ? activeRef : undefined}
            type="button"
            disabled={disabled}
            aria-current={active ? "step" : undefined}
            onClick={() => onSelect(i)}
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-3.5 text-sm font-semibold outline-current focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
            style={{
              fontFamily: FONT_UI,
              borderColor: active ? TOKENS.ink : TOKENS.border,
              background: active ? TOKENS.ink : TOKENS.card,
              color: active ? TOKENS.paper : TOKENS.ink,
            }}
          >
            <span>{i + 1}</span>
            {active ? <span className="max-w-[40vw] truncate font-medium sm:max-w-[320px]">{s.title}</span> : null}
          </button>
        );
      })}
    </nav>
  );
}
