// ---- Path: apps/web/src/components/controls/VoiceCommandBadge.tsx ----
"use client";

import { TOKENS } from "@tutor/shared";
import { Loader2, Mic, Square } from "lucide-react";
import { useRef } from "react";
import { useVoiceCommands } from "../../hooks/useVoiceCommands";
import { useLocale } from "../../lib/i18n/LocaleProvider";

/**
 * Single Brave-proof Voice Command & Spoken Q&A button:
 * - Tap once to speak a command ("pause", "next", "fullscreen", "থামো") or ask any question;
 *   auto-stops 1.2s after speech ends (or tap again to stop immediately).
 * - Hold (>260ms) works as Push-to-Talk as well.
 */
export function VoiceCommandBadge() {
  const cmd = useVoiceCommands();
  const { t } = useLocale();
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heldPtt = useRef(false);

  const isRecording = cmd.status === "ptt_recording";
  const isTranscribing = cmd.status === "transcribing";

  const clearHold = () => {
    if (holdTimer.current) {
      clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
  };

  const onPointerDown = () => {
    heldPtt.current = false;
    clearHold();
    if (isRecording || isTranscribing) return;
    holdTimer.current = setTimeout(() => {
      heldPtt.current = true;
      void cmd.startPtt();
    }, 260);
  };

  const onPointerUp = () => {
    clearHold();
    if (heldPtt.current) {
      cmd.stopPtt();
    }
  };

  const onClick = () => {
    if (heldPtt.current) {
      heldPtt.current = false;
      return;
    }
    cmd.toggle();
  };

  return (
    <button
      type="button"
      onClick={onClick}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      disabled={isTranscribing}
      aria-pressed={isRecording}
      aria-label={t("voiceCmd.tapHint")}
      title={t("voiceCmd.tapHint")}
      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors select-none disabled:opacity-60"
      style={{
        background: isRecording ? TOKENS.coral : TOKENS.paper,
        color: isRecording ? TOKENS.paper : TOKENS.ink,
        border: `1px solid ${isRecording ? TOKENS.coral : TOKENS.border}`,
      }}
    >
      {isTranscribing ? (
        <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
      ) : isRecording ? (
        <Square aria-hidden="true" className="size-3 fill-current" />
      ) : (
        <Mic aria-hidden="true" className="size-3.5" />
      )}
      <span>{isRecording ? t("voiceCmd.release") : t("voiceCmd.label")}</span>
    </button>
  );
}
