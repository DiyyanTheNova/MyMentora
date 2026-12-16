// ---- Path: apps/web/src/components/tutor/CaptionBar.tsx ----
"use client";
import { TOKENS } from "@tutor/shared";
import { splitCaption } from "../../lib/caption";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import { FONT_UI } from "../../lib/board-style";
import { usePlayer } from "../player/PlayerProvider";

function PlayerCaptionBar({ compact = false }: { compact?: boolean }) {
  const { caption, openPage } = usePlayer();
  const { t } = useLocale();
  if (!caption.text) return null;
  const { spoken, rest } = splitCaption(caption.text, caption.progress);
  return (
    <section
      aria-label={t("caption.label")}
      className={compact ? "px-4 py-2" : "px-4 py-3"}
      style={{ borderTop: `1px solid ${TOKENS.border}`, borderBottom: `1px solid ${TOKENS.border}`, background: TOKENS.card }}
    >
      <p className={compact ? "text-sm leading-snug" : "text-base leading-relaxed"}>
        <span style={{ color: TOKENS.ink }}>{spoken}</span>
        <span style={{ color: TOKENS.inkMuted }}>{rest}</span>
      </p>
      {caption.pages.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {caption.pages.map((pg) => (
            <button
              key={pg}
              type="button"
              onClick={() => openPage(pg)}
              className="rounded-md px-2 py-0.5 text-xs font-semibold underline-offset-2 hover:underline focus-visible:outline-2"
              style={{ color: TOKENS.coral, border: `1px solid ${TOKENS.border}` }}
            >
              [PDF p. {pg}]
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * Live captions: supports both standalone static props (Part B LessonView) and PlayerProvider context (Module 6).
 */
export function CaptionBar(props: { text?: string; progress?: number; compact?: boolean }) {
  const { t } = useLocale();
  if (props.text !== undefined) {
    const { spoken, rest } = splitCaption(props.text, props.progress ?? 1);
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label={t("caption.label")}
        className="min-h-[5.25rem] border-t px-4 py-3 text-base leading-relaxed sm:px-6"
        style={{ borderColor: TOKENS.border, background: TOKENS.paper, fontFamily: FONT_UI }}
      >
        <span style={{ color: TOKENS.ink }}>{spoken}</span>
        <span style={{ color: TOKENS.inkMuted }}>{rest}</span>
      </div>
    );
  }
  return <PlayerCaptionBar compact={props.compact ?? false} />;
}
