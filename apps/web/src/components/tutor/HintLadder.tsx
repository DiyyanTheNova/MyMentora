// ---- Path: apps/web/src/components/tutor/HintLadder.tsx ----
"use client";
import { LIMITS, TOKENS } from "@tutor/shared";
import { useState } from "react";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import { usePlayer } from "../player/PlayerProvider";

/** Socratic mode only. hint_level is server-authoritative (mirrored in ctx.hintLevel). "Show full solution" needs level ≥ 1 + confirm (R-17). */
export function HintLadder() {
  const { ctx, meta, actions } = usePlayer();
  const { t } = useLocale();
  const [confirming, setConfirming] = useState(false);
  if (meta?.mode !== "socratic_helper") return null;

  const level = ctx.hintLevel;
  const canReveal = ctx.state === "WAITING_SOCRATIC_INPUT" && level >= 1 && ctx.qaRequestId === null;

  return (
    <div className="px-4 py-2" style={{ borderTop: `1px solid ${TOKENS.border}` }}>
      <div className="flex items-center gap-2 text-xs" style={{ color: TOKENS.inkMuted }}>
        <span>{t("hint.title")}</span>
        <span role="img" aria-label={`${level} of ${LIMITS.MAX_HINT_LEVEL}`} className="flex gap-1">
          {Array.from({ length: LIMITS.MAX_HINT_LEVEL }, (_, i) => (
            <span
              key={i}
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{ background: i < level ? TOKENS.coral : TOKENS.border }}
            />
          ))}
        </span>
      </div>
      {canReveal && !confirming && (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="mt-2 text-xs font-semibold underline underline-offset-2"
          style={{ color: TOKENS.ink }}
        >
          {t("hint.reveal")}
        </button>
      )}
      {canReveal && confirming && (
        <div role="alertdialog" aria-label={t("hint.reveal")} className="mt-2 rounded-lg p-3 text-sm" style={{ background: TOKENS.paper, border: `1px solid ${TOKENS.border}` }}>
          <p>{t("hint.reveal_confirm")}</p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              className="rounded-md px-3 py-1 text-xs font-semibold"
              style={{ background: TOKENS.ink, color: TOKENS.paper }}
              onClick={() => {
                setConfirming(false);
                actions.revealSolution();
              }}
            >
              {t("hint.reveal_yes")}
            </button>
            <button type="button" className="rounded-md px-3 py-1 text-xs font-semibold" style={{ border: `1px solid ${TOKENS.border}` }} onClick={() => setConfirming(false)}>
              {t("hint.reveal_no")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
