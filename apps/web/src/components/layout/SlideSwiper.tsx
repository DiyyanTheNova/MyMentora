// ---- Path: apps/web/src/components/layout/SlideSwiper.tsx ----
// R-09: navigation (buttons / arrow keys / swipe / dots) only in TEACHING and COMPLETED. Targets must already be buffered.
"use client";
import { TOKENS } from "@tutor/shared";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import { usePlayer } from "../player/PlayerProvider";

export function SlideSwiper({ children }: { children: ReactNode }) {
  const { slides, ctx, actions } = usePlayer();
  const { t } = useLocale();
  const current = ctx.pointer.slide_index;
  const canSeek = ctx.state === "TEACHING" || ctx.state === "COMPLETED";
  const buffered = ctx.bufferedSteps;
  const count = Math.max(slides.length, buffered.length, 1);
  const start = useRef<{ x: number; y: number } | null>(null);

  const go = useCallback(
    (i: number) => {
      if (!canSeek || i < 0 || i === current || (buffered[i] ?? 0) === 0) return;
      actions.seek(i);
    },
    [canSeek, current, buffered, actions],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (e.key === "ArrowLeft") go(current - 1);
      else if (e.key === "ArrowRight") go(current + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, current]);

  const btn = "flex h-10 w-10 items-center justify-center rounded-full disabled:opacity-40";
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        className="min-h-0 flex-1"
        style={{ touchAction: "pan-y" }}
        onPointerDown={(e) => {
          start.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={(e) => {
          const s = start.current;
          start.current = null;
          if (!s) return;
          const dx = e.clientX - s.x;
          const dy = e.clientY - s.y;
          if (Math.abs(dx) > 70 && Math.abs(dy) < 40) go(dx < 0 ? current + 1 : current - 1);
        }}
      >
        {children}
      </div>
      <nav aria-label={t("nav.label")} className="flex items-center justify-center gap-2 py-1.5">
        <button type="button" className={btn} onClick={() => go(current - 1)} disabled={!canSeek || current === 0} aria-label={t("nav.prev")}>
          <ChevronLeft aria-hidden size={20} />
        </button>
        <ol className="flex items-center gap-1.5">
          {Array.from({ length: count }, (_, i) => (
            <li key={i}>
              <button
                type="button"
                onClick={() => go(i)}
                disabled={!canSeek || (buffered[i] ?? 0) === 0}
                aria-label={`${t("nav.slide")} ${i + 1}`}
                aria-current={i === current ? "step" : undefined}
                className="flex h-6 w-6 items-center justify-center disabled:cursor-default"
              >
                <span
                  className="block rounded-full"
                  style={{
                    width: i === current ? 10 : 7,
                    height: i === current ? 10 : 7,
                    background: i === current ? TOKENS.ink : (buffered[i] ?? 0) > 0 ? TOKENS.inkMuted : TOKENS.border,
                  }}
                />
              </button>
            </li>
          ))}
        </ol>
        <button type="button" className={btn} onClick={() => go(current + 1)} disabled={!canSeek || (buffered[current + 1] ?? 0) === 0} aria-label={t("nav.next")}>
          <ChevronRight aria-hidden size={20} />
        </button>
      </nav>
    </div>
  );
}
