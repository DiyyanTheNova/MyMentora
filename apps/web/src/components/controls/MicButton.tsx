// ---- Path: apps/web/src/components/controls/MicButton.tsx ----
"use client";
import { TOKENS } from "@tutor/shared";
import { Loader2, Mic, Square } from "lucide-react";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import type { SttState } from "../../hooks/useStt";

type Props = { state: SttState; allowed: boolean; speaking: boolean; onStart(): void; onStop(): void };

/** I-2: disabled while the tutor is speaking or the machine hasn't enabled the mic. */
export function MicButton({ state, allowed, speaking, onStart, onStop }: Props) {
  const { t } = useLocale();
  const recording = state === "recording";
  const busy = state === "transcribing";
  const disabled = busy || (!recording && !allowed);
  const label = recording ? t("mic.stop") : busy ? t("mic.transcribing") : speaking ? t("mic.busy") : t("mic.start");
  return (
    <button
      type="button"
      onClick={recording ? onStop : onStart}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="inline-flex h-11 w-11 items-center justify-center rounded-full disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2"
      style={{ background: recording ? TOKENS.coral : TOKENS.card, color: recording ? "#FFFFFF" : TOKENS.ink, border: `1px solid ${TOKENS.border}` }}
    >
      {busy ? <Loader2 aria-hidden size={18} className="motion-safe:animate-spin" /> : recording ? <Square aria-hidden size={16} /> : <Mic aria-hidden size={18} />}
    </button>
  );
}
