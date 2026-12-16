// ---- Path: apps/web/src/components/controls/RaiseHandButton.tsx ----
// The ONLY file allowed to reference the reserved warm-amber token (CI grep gate, §6.7).
"use client";
import { TOKENS } from "@tutor/shared";
import type { PlaybackState } from "@tutor/shared";
import { Hand } from "lucide-react";
import { useLocale } from "../../lib/i18n/LocaleProvider";

type Props = { state: PlaybackState; onRaise(): void; compact?: boolean };

export function RaiseHandButton({ state, onRaise, compact = false }: Props) {
  const { t } = useLocale();
  const enabled = state === "TEACHING" || state === "ANSWERING_QA" || state === "COMPLETED";
  const label =
    state === "HAND_RAISED_FINISHING_STEP" ? t("hand.raised")
    : state === "LISTENING_QA" || state === "CIRCLING_ANNOTATE" || state === "WAITING_SOCRATIC_INPUT" ? t("hand.up")
    : state === "ANSWERING_QA" ? t("hand.followup")
    : state === "COMPLETED" ? t("hand.ask")
    : t("hand.raise");
  const raised = state === "HAND_RAISED_FINISHING_STEP" || state === "LISTENING_QA" || state === "CIRCLING_ANNOTATE" || state === "WAITING_SOCRATIC_INPUT";

  return (
    <button
      type="button"
      onClick={onRaise}
      disabled={!enabled}
      aria-pressed={raised}
      title={label}
      className={`inline-flex min-w-0 items-center justify-center gap-1.5 rounded-full font-semibold transition-transform active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 ${
        compact ? "h-9 max-w-[148px] px-3 text-xs" : "min-h-11 px-5 text-sm"
      }`}
      style={{ background: TOKENS.amber, color: TOKENS.ink }}
    >
      <Hand aria-hidden className="shrink-0" size={compact ? 15 : 18} />
      <span className="truncate">{label}</span>
    </button>
  );
}
