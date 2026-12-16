// ---- Path: apps/web/src/components/controls/VoiceModelPicker.tsx ----
"use client";

import { TOKENS, VOICE_PRESETS, type VoicePresetId } from "@tutor/shared";
import { Volume2 } from "lucide-react";
import { useState } from "react";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import type { TierPref } from "../../lib/tts/types";
import { usePlayer } from "../player/PlayerProvider";
import { KokoroOptInDialog } from "./KokoroOptInDialog";

export function VoiceModelPicker() {
  const { voice, meta } = usePlayer();
  const { t } = useLocale();
  const [dialog, setDialog] = useState(false);
  const lang = meta?.language ?? "en";
  const tier = voice.prefs.ttsTier;

  const onTier = (v: string) => {
    const tierChoice: TierPref = v === "kokoro" || v === "server" ? v : "browser";
    if (!voice.chooseTier(tierChoice)) setDialog(true);
  };

  const tierPresets = VOICE_PRESETS.filter((p) => p.tier === tier);
  const uniqueVoices = Array.from(new Map(voice.voices.map((v) => [v.uri, v])).values());

  const kokoroNote =
    tier !== "kokoro" ? null
    : lang !== "en" ? t("voice.kokoro_unsupported")
    : voice.kokoroStatus === "loading" ? t("voice.kokoro_loading")
    : voice.kokoroStatus === "ready" ? t("voice.kokoro_ready")
    : voice.kokoroStatus === "unsupported" ? t("voice.kokoro_unsupported")
    : voice.kokoroStatus === "error" ? t("voice.kokoro_error")
    : null;

  const currentPresetLabel =
    tier === "browser"
      ? (uniqueVoices.find((v) => v.uri === voice.prefs.voice)?.label ?? t("voice.auto"))
      : (tierPresets.find((p) => p.id === voice.prefs.voicePreset)?.label ?? tierPresets[0]?.label ?? voice.prefs.voicePreset);

  return (
    <div className="flex flex-col gap-2.5 text-xs" style={{ color: TOKENS.inkMuted }}>
      <p className="truncate rounded-md bg-paper px-2 py-1 text-[11px] font-semibold text-ink">
        {t("voice.active", { name: currentPresetLabel })}
      </p>
      <label className="flex flex-col gap-1">
        <span className="font-semibold">{t("voice.tier")}</span>
        <select
          aria-label={t("voice.tier")}
          value={tier}
          onChange={(e) => onTier(e.target.value)}
          className="w-full rounded-md px-2 py-1.5 text-sm"
          style={{ background: TOKENS.card, color: TOKENS.ink, border: `1px solid ${TOKENS.border}` }}
        >
          <option value="browser">{t("voice.tier_browser")}</option>
          <option value="kokoro">{t("voice.tier_kokoro")}</option>
          <option value="server">{t("voice.tier_server")}</option>
        </select>
      </label>

      {kokoroNote && <p role="status">{kokoroNote}</p>}

      {tier === "server" && !voice.serverTtsEnabled && (
        <p
          role="status"
          className="rounded-lg border border-ink/15 bg-paper px-2.5 py-2 text-[11px] font-medium text-ink-muted"
        >
          {t("voice.studioError")}
        </p>
      )}

      {tier === "browser" && !voice.hasNaturalVoice && (
        <div
          role="status"
          className="flex flex-col gap-1.5 rounded-lg border border-ink/15 bg-paper px-2.5 py-2 text-[11px] text-ink"
        >
          <span>{t("voice.roboticWarning")}</span>
          {voice.serverTtsEnabled ? (
            <button
              type="button"
              onClick={() => onTier("server")}
              className="self-start rounded-full bg-ink px-2.5 py-1 text-[11px] font-semibold text-paper hover:opacity-90"
            >
              {t("voice.switchStudio")}
            </button>
          ) : lang === "en" && voice.kokoroSupported ? (
            <button
              type="button"
              onClick={() => onTier("kokoro")}
              className="self-start rounded-full bg-ink px-2.5 py-1 text-[11px] font-semibold text-paper hover:opacity-90"
            >
              {t("voice.switchKokoro")}
            </button>
          ) : null}
        </div>
      )}

      {tier === "browser" && uniqueVoices.length > 0 && (
        <label className="flex flex-col gap-1">
          <span className="font-semibold">{t("voice.pick")}</span>
          <select
            aria-label={t("voice.pick")}
            value={voice.prefs.voice}
            onChange={(e) => {
              voice.setVoicePreset("browser_auto");
              voice.setVoice(e.target.value);
            }}
            className="w-full rounded-md px-2 py-1.5 text-sm"
            style={{ background: TOKENS.card, color: TOKENS.ink, border: `1px solid ${TOKENS.border}` }}
          >
            <option value="">{t("voice.auto")}</option>
            {uniqueVoices.map((v, idx) => (
              <option key={`${v.uri}::${idx}`} value={v.uri}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
      )}

      {(tier === "kokoro" || tier === "server") && (
        <label className="flex flex-col gap-1">
          <span className="font-semibold">{t("voice.persona")}</span>
          <select
            aria-label={t("voice.persona")}
            value={
              tierPresets.some((p) => p.id === voice.prefs.voicePreset)
                ? voice.prefs.voicePreset
                : (tierPresets[0]?.id ?? "Kore")
            }
            onChange={(e) => voice.setVoicePreset(e.target.value as VoicePresetId)}
            className="w-full rounded-md px-2 py-1.5 text-sm"
            style={{ background: TOKENS.card, color: TOKENS.ink, border: `1px solid ${TOKENS.border}` }}
          >
            {tierPresets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      )}

      <button
        type="button"
        onClick={() => voice.previewVoice()}
        disabled={voice.speaking}
        className="inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50"
        style={{ background: TOKENS.paper, color: TOKENS.ink, border: `1px solid ${TOKENS.border}` }}
      >
        <Volume2 aria-hidden="true" className="size-3.5" />
        <span>{t("voice.preview")}</span>
      </button>

      <KokoroOptInDialog
        open={dialog}
        onDecline={() => setDialog(false)}
        onAccept={() => {
          setDialog(false);
          voice.acceptKokoro();
        }}
      />
    </div>
  );
}
