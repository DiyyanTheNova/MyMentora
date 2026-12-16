// ---- Path: apps/web/src/components/controls/SpeedControl.tsx ----
"use client";
import { LIMITS, TOKENS } from "@tutor/shared";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import { usePlayer } from "../player/PlayerProvider";

export function SpeedControl() {
  const { voice } = usePlayer();
  const { t } = useLocale();
  const rate = voice.prefs.rate;
  return (
    <label className="flex items-center gap-2 text-xs" style={{ color: TOKENS.inkMuted }}>
      <span className="w-10 shrink-0">{t("voice.speed")}</span>
      <input
        type="range"
        min={LIMITS.TTS_RATE_MIN}
        max={LIMITS.TTS_RATE_MAX}
        step={0.1}
        value={rate}
        onChange={(e) => voice.setRate(Number(e.target.value))}
        aria-valuetext={`${rate.toFixed(1)} times`}
        className="min-w-0 flex-1"
      />
      <span className="w-8 text-right tabular-nums" style={{ color: TOKENS.ink }}>
        {rate.toFixed(1)}×
      </span>
    </label>
  );
}
