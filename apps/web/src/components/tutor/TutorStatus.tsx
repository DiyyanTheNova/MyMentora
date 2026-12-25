// ---- Path: apps/web/src/components/tutor/TutorStatus.tsx ----
"use client";
import { TOKENS, VOICE_PRESETS, type ToolName } from "@tutor/shared";
import { Calculator, FileSearch, Globe, Pause, Play, SlidersHorizontal, Sparkles, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import { SpeedControl } from "../controls/SpeedControl";
import { VoiceModelPicker } from "../controls/VoiceModelPicker";
import { UiSoundToggle } from "../ui/UiSoundToggle";
import { usePlayer } from "../player/PlayerProvider";

function ToolIcon({ tool }: { tool: ToolName }) {
  if (tool === "google_search") return <Globe aria-hidden="true" className="size-3 text-[#2563EB]" />;
  if (tool === "verify_math") return <Calculator aria-hidden="true" className="size-3 text-[#1E8E5A]" />;
  if (tool === "request_illustration") return <Sparkles aria-hidden="true" className="size-3 text-[#E0563B]" />;
  return <FileSearch aria-hidden="true" className="size-3 text-[#1E3A7A]" />;
}

export function TutorStatus() {
  const { ctx, voice, stream, slides, toolActivities, actions } = usePlayer();
  const { t } = useLocale();
  const [pickerOpen, setPickerOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  const pausable =
    !ctx.paused &&
    (ctx.state === "TEACHING" ||
      ctx.state === "HAND_RAISED_FINISHING_STEP" ||
      ctx.state === "ANSWERING_QA" ||
      ctx.state === "RESUMING");
  const canPlayOrResume =
    ctx.paused ||
    ctx.state === "IDLE" ||
    ctx.state === "WAITING_SOCRATIC_INPUT" ||
    (ctx.state === "TEACHING" && !voice.speaking);

  // Spacebar shortcut toggles Pause / Resume when user is not typing inside an input/textarea.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        tag === "BUTTON" ||
        target?.isContentEditable
      ) {
        return;
      }
      if (pausable) {
        e.preventDefault();
        actions.pause();
      } else if (canPlayOrResume) {
        e.preventDefault();
        actions.resume();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pausable, canPlayOrResume, actions]);

  // Close voice popover on outside pointer down or Escape.
  useEffect(() => {
    if (!pickerOpen) return;
    const onDown = (ev: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(ev.target as Node)) setPickerOpen(false);
    };
    const onEsc = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setPickerOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onEsc);
    };
  }, [pickerOpen]);

  const label =
    stream.status === "loading" ? t("player.loading")
    : ctx.paused ? t("status.paused")
    : ctx.state === "IDLE" ? (ctx.startRequested ? t("player.preparing") : t("status.idle"))
    : ctx.state === "TEACHING" ? (ctx.starved ? t("status.starved") : t("status.teaching"))
    : ctx.state === "HAND_RAISED_FINISHING_STEP" ? t("status.hand_raised")
    : ctx.state === "CIRCLING_ANNOTATE" ? t("status.circling")
    : ctx.state === "LISTENING_QA" ? t("status.listening")
    : ctx.state === "ANSWERING_QA" ? (voice.speaking ? t("status.answering_speaking") : t("status.answering"))
    : ctx.state === "WAITING_SOCRATIC_INPUT" ? t("status.waiting")
    : ctx.state === "RESUMING" ? t("status.resuming")
    : t("status.completed");
  const busy = !ctx.paused && (ctx.starved || ctx.state === "ANSWERING_QA" || stream.status === "loading");
  const stepCount = slides[ctx.pointer.slide_index]?.steps.length ?? 0;

  const shortVoiceName =
    voice.prefs.ttsTier === "browser"
      ? t("voice.tier_browser").split(" ")[0]
      : (VOICE_PRESETS.find((p) => p.id === voice.prefs.voicePreset)?.label.split("·")[0]?.trim() ?? voice.prefs.voicePreset);

  return (
    <div
      className="sticky top-0 z-20 flex flex-col gap-2 border-b px-3.5 py-2.5"
      style={{ borderColor: TOKENS.border, background: TOKENS.card }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2" role="status" aria-live="polite">
          <span className="shrink-0 rounded-sm bg-[#B93F27] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
            {t("player.tutorBadge")}
          </span>
          <div
            className="inline-flex min-w-0 items-center gap-1.5 rounded-full border px-2.5 py-1 shadow-xs"
            style={{ borderColor: "rgba(20, 23, 34, 0.14)", background: TOKENS.paper }}
          >
            {voice.speaking && !ctx.paused ? (
              <svg
                width="13"
                height="10"
                viewBox="0 0 16 12"
                fill="none"
                aria-hidden="true"
                className="shrink-0 text-[#E0563B]"
              >
                <rect x="0" y="5" width="2" height="7" rx="1" fill="currentColor" />
                <rect x="4" y="1" width="2" height="11" rx="1" fill="currentColor" />
                <rect x="8" y="3" width="2" height="9" rx="1" fill="currentColor" />
                <rect x="12" y="4" width="2" height="8" rx="1" fill="currentColor" />
              </svg>
            ) : (
              <span
                aria-hidden="true"
                className={`inline-block h-2 w-2 shrink-0 rounded-full ${busy ? "motion-safe:animate-pulse" : ""}`}
                style={{
                  backgroundColor: ctx.paused
                    ? TOKENS.coral
                    : ctx.state === "TEACHING"
                      ? TOKENS.emerald
                      : TOKENS.inkMuted,
                }}
              />
            )}
            <span className="truncate text-xs font-semibold tabular-nums" style={{ color: TOKENS.ink }}>
              {label}
              {stepCount > 0 ? ` · ${ctx.pointer.step_index + 1}/${stepCount}` : ""}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {(pausable || canPlayOrResume) && (
            <button
              type="button"
              onClick={pausable ? actions.pause : actions.resume}
              aria-label={pausable ? t("player.pause") : t("player.resumeBtn")}
              title={`${pausable ? t("player.pause") : t("player.resumeBtn")} (${t("player.spaceHint")})`}
              className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-semibold transition-colors"
              style={{
                background: ctx.paused ? TOKENS.ink : TOKENS.paper,
                color: ctx.paused ? TOKENS.paper : TOKENS.ink,
                border: `1px solid ${TOKENS.border}`,
              }}
            >
              {pausable ? <Pause aria-hidden="true" className="size-3.5" /> : <Play aria-hidden="true" className="size-3.5" />}
              <span className="hidden sm:inline">{pausable ? t("player.pause") : t("player.resumeBtn")}</span>
            </button>
          )}

          <button
            type="button"
            onClick={voice.toggleMute}
            aria-pressed={voice.muted}
            aria-label={voice.muted ? t("player.unmute") : t("player.mute")}
            title={voice.muted ? t("player.unmute") : t("player.mute")}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors"
            style={{
              background: voice.muted ? "#FEF2F2" : TOKENS.paper,
              color: voice.muted ? TOKENS.coral : TOKENS.ink,
              border: `1px solid ${voice.muted ? TOKENS.coral : TOKENS.border}`,
            }}
          >
            {voice.muted ? <VolumeX aria-hidden="true" className="size-3.5" /> : <Volume2 aria-hidden="true" className="size-3.5" />}
          </button>

          <div ref={popoverRef} className="relative">
            <button
              type="button"
              onClick={() => setPickerOpen((o) => !o)}
              aria-expanded={pickerOpen}
              aria-label={t("voice.settings")}
              title={t("voice.settings")}
              className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-semibold transition-colors"
              style={{
                background: pickerOpen ? TOKENS.ink : TOKENS.paper,
                color: pickerOpen ? TOKENS.paper : TOKENS.ink,
                border: `1px solid ${TOKENS.border}`,
              }}
            >
              <SlidersHorizontal aria-hidden="true" className="size-3.5" />
              <span className="max-w-[56px] truncate">{shortVoiceName}</span>
            </button>
            {pickerOpen && (
              <div
                className="absolute right-0 top-full z-40 mt-2 flex w-72 max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-xl p-3 shadow-xl"
                style={{ background: TOKENS.card, border: `1.5px solid ${TOKENS.ink}` }}
              >
                <SpeedControl />
                <VoiceModelPicker />
                <div className="flex items-center justify-between border-t pt-2.5 text-xs" style={{ borderColor: TOKENS.border }}>
                  <span className="font-semibold" style={{ color: TOKENS.inkMuted }}>
                    {t("sound.label")}
                  </span>
                  <UiSoundToggle />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {(toolActivities.length > 0 || voice.muted || voice.autoplayBlocked) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {voice.autoplayBlocked && (
            <button
              type="button"
              onClick={() => {
                voice.unlock();
                if (ctx.paused) actions.resume();
              }}
              className="inline-flex items-center gap-1 rounded-full border border-coral bg-[#FEF2F2] px-2.5 py-0.5 text-[11px] font-bold text-coral hover:bg-coral hover:text-white"
            >
              <Volume2 aria-hidden="true" className="size-3" />
              <span>{t("player.tapToUnmute")}</span>
            </button>
          )}
          {voice.muted && (
            <span className="inline-flex items-center gap-1 rounded-full border border-coral/30 bg-[#FEF2F2] px-2 py-0.5 text-[11px] font-semibold text-coral">
              {t("player.mutedTag")}
            </span>
          )}
          {toolActivities.map((act) => (
            <span
              key={act.id}
              className="inline-flex items-center gap-1 rounded-full border border-ink/15 bg-paper px-2 py-0.5 text-[11px] font-semibold text-ink"
            >
              <ToolIcon tool={act.tool} />
              <span>{act.label}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
