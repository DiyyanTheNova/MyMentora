// ---- Path: apps/web/src/components/controls/TextQuestionDrawer.tsx ----
"use client";
import { TOKENS } from "@tutor/shared";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowUp, Hand, Languages, PenLine, Radio, Send } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { getCapabilities, startLiveVoiceSession } from "../../lib/api-client";
import { useAuthSession } from "../../hooks/useAuthSession";
import { useVoiceCommands } from "../../hooks/useVoiceCommands";
import type { StringKey } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import { usePlayer } from "../player/PlayerProvider";
import { ChatLog } from "../tutor/ChatLog";
import { HintLadder } from "../tutor/HintLadder";
import { MicButton } from "./MicButton";
import { RaiseHandButton } from "./RaiseHandButton";
import { VoiceCommandBadge } from "./VoiceCommandBadge";

/**
 * Unified Tutor Composer & Q&A Drawer.
 * - `rail` (Desktop): always-visible fluent Claude.ai-style composer card docked at the bottom of the right rail.
 * - `sheet` (Mobile): bottom sheet opened by the playback machine when Q&A / Socratic input is active.
 */
export function TextQuestionDrawer({ variant }: { variant: "rail" | "sheet" }) {
  const p = usePlayer();
  const { sessionReady } = useAuthSession({ autoGuest: true });
  const cmd = useVoiceCommands();
  const { t, tr } = useLocale();
  const reduce = useReducedMotion();
  const { ctx, qa, actions, stt, voice, slide, lessonId, meta } = p;
  const [liveVoiceEnabled, setLiveVoiceEnabled] = useState(false);
  const [translateTo, setTranslateTo] = useState<"en" | "bn">("bn");
  const [liveSessionId, setLiveSessionId] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!sessionReady) return;
    if (variant === "sheet" && !qa.panelOpen) return;
    let active = true;
    void getCapabilities()
      .then((c) => {
        if (active) setLiveVoiceEnabled(c.liveVoiceEnabled);
      })
      .catch(() => {
        if (active) setLiveVoiceEnabled(false);
      });
    return () => {
      active = false;
    };
  }, [sessionReady, qa.panelOpen, variant]);

  // Auto-size the unified composer textarea cleanly (1–4 lines).
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [qa.draft]);

  if (variant === "sheet" && !qa.panelOpen) return null;

  const socratic = ctx.qaContext === "socratic_reply";
  const state = ctx.state;
  const inInput = state === "LISTENING_QA" || state === "WAITING_SOCRATIC_INPUT";
  const hasQuiz = !!slide?.steps[ctx.pointer.step_index]?.canvas_actions.some((a) => a.type === "diagnostic_quiz");
  const canPen =
    state === "TEACHING" ||
    state === "COMPLETED" ||
    state === "ANSWERING_QA" ||
    state === "HAND_RAISED_FINISHING_STEP" ||
    inInput;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (variant === "rail") {
      if (qa.canSendPrompt) actions.askOrCommand();
    } else if (qa.canSubmit) {
      actions.submit();
    }
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (variant === "rail") {
        if (qa.canSendPrompt) actions.askOrCommand();
      } else if (qa.canSubmit) {
        actions.submit();
      }
    }
  };

  if (variant === "rail") {
    const cmdBanner = cmd.micError
      ? t("voiceCmd.micDenied")
      : cmd.actionKey
        ? t(cmd.actionKey)
        : cmd.lastHeard
          ? t("voiceCmd.heard", { text: cmd.lastHeard })
          : cmd.status !== "off" && cmd.status !== "muted_qa"
            ? t(`voiceCmd.status.${cmd.status}` as StringKey)
            : null;

    return (
      <section
        aria-label={socratic ? t("qa.title_socratic") : t("qa.title")}
        className="shrink-0 border-t px-3 pb-3 pt-2.5"
        style={{ borderColor: TOKENS.border, background: TOKENS.paper }}
      >
        {cmdBanner && (
          <p
            role="status"
            aria-live="polite"
            className="mb-2 truncate rounded-full px-3 py-1 text-[11px] font-semibold"
            style={{
              background: cmd.micError ? "#FEF2F2" : TOKENS.card,
              color: cmd.micError ? TOKENS.coral : TOKENS.ink,
              border: `1px solid ${cmd.micError ? TOKENS.coral : TOKENS.border}`,
            }}
          >
            {cmdBanner}
          </p>
        )}
        {(state === "HAND_RAISED_FINISHING_STEP" ||
          state === "CIRCLING_ANNOTATE" ||
          state === "LISTENING_QA" ||
          state === "WAITING_SOCRATIC_INPUT" ||
          (qa.panelOpen && liveVoiceEnabled)) && (
          <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 text-xs">
            <span className="font-semibold" style={{ color: TOKENS.inkMuted }}>
              {state === "HAND_RAISED_FINISHING_STEP"
                ? ctx.penRequested
                  ? t("qa.pen_queued")
                  : t("status.hand_raised")
                : state === "CIRCLING_ANNOTATE"
                  ? t("pen.hint")
                  : state === "WAITING_SOCRATIC_INPUT"
                    ? t("qa.title_socratic")
                    : state === "LISTENING_QA"
                      ? t("status.listening")
                      : t("qa.title")}
            </span>

            <div className="flex flex-wrap items-center gap-1.5">
              {qa.panelOpen && liveVoiceEnabled && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      void startLiveVoiceSession({
                        lesson_id: lessonId,
                        language: meta?.language ?? "en",
                        translate_to: translateTo,
                      })
                        .then((s) => setLiveSessionId(s.session_id))
                        .catch(() => setLiveSessionId(null))
                    }
                    className="inline-flex items-center gap-1 rounded-full border border-ink/20 bg-card px-2 py-0.5 text-[11px] font-semibold text-ink hover:bg-paper"
                  >
                    <Radio aria-hidden="true" className="size-3 text-emerald" />
                    <span>{liveSessionId ? t("qa.liveVoiceReady") : t("qa.liveVoice")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTranslateTo((prev) => (prev === "bn" ? "en" : "bn"))}
                    className="inline-flex items-center gap-1 rounded-full border border-ink/15 bg-card px-2 py-0.5 text-[11px] font-semibold text-ink-muted hover:text-ink"
                  >
                    <Languages aria-hidden="true" className="size-3" />
                    <span>{translateTo === "bn" ? "EN→বাংলা" : "বাংলা→EN"}</span>
                  </button>
                </>
              )}

              {(state === "HAND_RAISED_FINISHING_STEP" || state === "LISTENING_QA") && (
                <button
                  type="button"
                  onClick={actions.lowerHand}
                  className="rounded-full bg-ink px-2.5 py-1 text-[11px] font-semibold text-paper transition-opacity hover:opacity-90"
                >
                  {state === "LISTENING_QA" ? t("qa.resumeLesson") : t("qa.never_mind")}
                </button>
              )}

              {state === "WAITING_SOCRATIC_INPUT" && (
                <button
                  type="button"
                  onClick={hasQuiz ? actions.finishQuiz : actions.continueLesson}
                  className="rounded-full border border-ink/20 bg-card px-2.5 py-1 text-[11px] font-semibold text-ink hover:bg-paper"
                >
                  {hasQuiz ? t("qa.finish_quiz") : t("qa.continue")}
                </button>
              )}
            </div>
          </div>
        )}

        {qa.errorKey && !qa.chat.some((m) => m.isError && m.errorKey === qa.errorKey) && (
          <p
            role="alert"
            className="mb-2 flex items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-xs"
            style={{ background: "#FDECEA", color: TOKENS.coral }}
          >
            <span>{tr(qa.errorKey)}</span>
            <button type="button" className="font-semibold underline" onClick={qa.dismissError}>
              OK
            </button>
          </p>
        )}

        <form
          onSubmit={onSubmit}
          className="rounded-2xl border-[1.5px] border-ink bg-card p-2.5 shadow-xs transition-shadow focus-within:shadow-md"
        >
          <label className="sr-only" htmlFor="qa-draft-rail">
            {socratic ? t("qa.placeholder_socratic") : t("qa.askPlaceholder")}
          </label>
          <textarea
            ref={textareaRef}
            id="qa-draft-rail"
            value={qa.draft}
            maxLength={qa.maxChars}
            rows={1}
            onChange={(e) => qa.setDraft(e.target.value)}
            onKeyDown={onKey}
            placeholder={socratic ? t("qa.placeholder_socratic") : t("qa.askPlaceholder")}
            className="max-h-28 w-full resize-none bg-transparent px-1 py-1 text-sm leading-snug text-ink placeholder:text-ink-muted focus:outline-none"
          />

          {(stt.interim || ctx.snapshot !== "none") && (
            <div className="mb-1.5 flex flex-wrap items-center gap-2 px-1 text-[11px]">
              {stt.interim && (
                <span className="italic" style={{ color: TOKENS.inkMuted }} aria-live="polite">
                  {stt.interim}
                </span>
              )}
              {ctx.snapshot !== "none" && (
                <span
                  role="status"
                  className="rounded-full px-2 py-0.5 font-medium"
                  style={{
                    background: TOKENS.paper,
                    color: ctx.snapshot === "failed" ? TOKENS.coral : TOKENS.inkMuted,
                    border: `1px solid ${TOKENS.border}`,
                  }}
                >
                  {ctx.snapshot === "capturing"
                    ? t("qa.circle_capturing")
                    : ctx.snapshot === "ready"
                      ? t("qa.circle_ready")
                      : t("qa.circle_failed")}
                </span>
              )}
            </div>
          )}

          <div className="mt-1.5 flex items-center justify-between gap-1.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <button
                type="button"
                onClick={actions.openPen}
                disabled={!canPen}
                aria-label={t("qa.pen")}
                title={t("qa.pen")}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-paper disabled:opacity-40"
                style={{ border: `1px solid ${TOKENS.border}`, color: TOKENS.ink }}
              >
                <PenLine aria-hidden="true" className="size-4" />
              </button>

              <VoiceCommandBadge />

              {(qa.micAllowed || stt.state !== "idle") && (
                <MicButton
                  state={stt.state}
                  allowed={qa.micAllowed}
                  speaking={voice.speaking}
                  onStart={stt.start}
                  onStop={stt.stop}
                />
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <RaiseHandButton state={ctx.state} onRaise={actions.raiseHand} compact />
              <button
                type="submit"
                disabled={!qa.canSendPrompt}
                aria-label={t("qa.send")}
                title={t("qa.askHint")}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-opacity disabled:opacity-35"
                style={{ background: TOKENS.ink, color: TOKENS.paper }}
              >
                <ArrowUp aria-hidden="true" className="size-4" />
              </button>
            </div>
          </div>
        </form>
      </section>
    );
  }

  return (
    <motion.section
      initial={reduce ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      aria-label={socratic ? t("qa.title_socratic") : t("qa.title")}
      className="fixed inset-x-0 z-30 flex max-h-[64dvh] flex-col overflow-y-auto rounded-t-2xl border-t-[1.5px] border-ink shadow-2xl"
      style={{
        background: TOKENS.paper,
        bottom: "calc(4.5rem + env(safe-area-inset-bottom, 0px))",
      }}
    >
      <header className="flex items-center justify-between border-b border-ink/15 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Hand aria-hidden="true" className="size-4 text-[#E0563B]" />
          <h2 className="font-display text-base font-bold" style={{ color: TOKENS.ink }}>
            {socratic ? t("qa.title_socratic") : t("qa.title")}
          </h2>
        </div>
        {state === "LISTENING_QA" && (
          <button
            type="button"
            onClick={actions.lowerHand}
            className="rounded-full bg-ink px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-ink-muted"
          >
            {t("qa.resumeLesson")}
          </button>
        )}
      </header>

      <ChatLog compact />

      {state === "HAND_RAISED_FINISHING_STEP" && (
        <p className="px-4 py-2 text-sm" style={{ color: TOKENS.inkMuted }} role="status">
          {ctx.penRequested ? t("qa.pen_queued") : t("status.hand_raised")}
        </p>
      )}
      {state === "CIRCLING_ANNOTATE" && (
        <p className="px-4 py-2 text-sm" style={{ color: TOKENS.inkMuted }} role="status">
          {t("pen.hint")}
        </p>
      )}
      {(state === "ANSWERING_QA" || state === "RESUMING") && (
        <p className="px-4 py-2 text-sm" style={{ color: TOKENS.inkMuted }} role="status">
          {state === "RESUMING" ? t("status.resuming") : t("qa.thinking")}
        </p>
      )}

      {inInput && (
        <form onSubmit={onSubmit} className="flex flex-col gap-2 px-4 py-3">
          <label className="sr-only" htmlFor="qa-draft-sheet">
            {socratic ? t("qa.placeholder_socratic") : t("qa.placeholder")}
          </label>
          <textarea
            id="qa-draft-sheet"
            value={qa.draft}
            maxLength={qa.maxChars}
            rows={3}
            onChange={(e) => qa.setDraft(e.target.value)}
            onKeyDown={onKey}
            placeholder={socratic ? t("qa.placeholder_socratic") : t("qa.placeholder")}
            className="w-full resize-none rounded-xl p-3 text-sm"
            style={{ background: TOKENS.card, color: TOKENS.ink, border: `1px solid ${TOKENS.border}` }}
          />
          {stt.interim && (
            <p className="text-xs italic" style={{ color: TOKENS.inkMuted }} aria-live="polite">
              {stt.interim}
            </p>
          )}
          {ctx.snapshot !== "none" && (
            <p className="text-xs" role="status" style={{ color: ctx.snapshot === "failed" ? TOKENS.coral : TOKENS.inkMuted }}>
              {ctx.snapshot === "capturing" ? t("qa.circle_capturing") : ctx.snapshot === "ready" ? t("qa.circle_ready") : t("qa.circle_failed")}
            </p>
          )}
          <div className="flex items-center gap-2">
            <MicButton state={stt.state} allowed={qa.micAllowed} speaking={voice.speaking} onStart={stt.start} onStop={stt.stop} />
            <button
              type="button"
              onClick={actions.openPen}
              disabled={!canPen}
              className="inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-medium disabled:opacity-50"
              style={{ border: `1px solid ${TOKENS.border}`, color: TOKENS.ink }}
            >
              <PenLine aria-hidden size={16} />
              {t("qa.pen")}
            </button>
            <button
              type="submit"
              disabled={!qa.canSubmit}
              className="ml-auto inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold disabled:opacity-50"
              style={{ background: TOKENS.ink, color: TOKENS.paper }}
            >
              <Send aria-hidden size={16} />
              {t("qa.send")}
            </button>
          </div>
        </form>
      )}

      {state === "HAND_RAISED_FINISHING_STEP" && (
        <div className="flex gap-2 px-4 pb-3">
          <button
            type="button"
            onClick={actions.openPen}
            className="inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-medium"
            style={{ border: `1px solid ${TOKENS.border}`, color: TOKENS.ink }}
          >
            <PenLine aria-hidden size={16} />
            {t("qa.pen")}
          </button>
        </div>
      )}

      <HintLadder />

      {qa.errorKey && (
        <p role="alert" className="mx-4 mb-2 rounded-lg px-3 py-2 text-sm" style={{ background: "#FDECEA", color: TOKENS.coral }}>
          {tr(qa.errorKey)}{" "}
          <button type="button" className="underline" onClick={qa.dismissError}>
            OK
          </button>
        </p>
      )}

      <footer className="flex justify-end gap-2 px-4 pb-3">
        {(state === "HAND_RAISED_FINISHING_STEP" || state === "LISTENING_QA") && (
          <button type="button" onClick={actions.lowerHand} className="text-sm underline underline-offset-2" style={{ color: TOKENS.inkMuted }}>
            {t("qa.never_mind")}
          </button>
        )}
        {state === "WAITING_SOCRATIC_INPUT" && (
          <button
            type="button"
            onClick={hasQuiz ? actions.finishQuiz : actions.continueLesson}
            className="rounded-full px-4 py-2 text-sm font-semibold"
            style={{ border: `1px solid ${TOKENS.border}`, color: TOKENS.ink }}
          >
            {hasQuiz ? t("qa.finish_quiz") : t("qa.continue")}
          </button>
        )}
      </footer>
    </motion.section>
  );
}
