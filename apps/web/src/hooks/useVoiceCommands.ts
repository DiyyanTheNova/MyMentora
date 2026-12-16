// ---- Path: apps/web/src/hooks/useVoiceCommands.ts ----
"use client";

import { LIMITS, LessonRefIdSchema } from "@tutor/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import type { StringKey } from "../lib/i18n";
import { useLocale } from "../lib/i18n/LocaleProvider";
import { postStt } from "../lib/api-client";
import { parseVoiceCommand, type VoiceCommandIntent } from "../lib/playback/voice-commands";
import { usePlayer } from "../components/player/PlayerProvider";

const pickMime = (): string | undefined =>
  ["audio/webm;codecs=opus", "audio/mp4"].find(
    (m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m),
  );

export type VoiceCommandStatus = "off" | "listening" | "muted_tts" | "muted_qa" | "ptt_recording" | "transcribing";

const INTENT_FEEDBACK_KEY: Record<VoiceCommandIntent["type"], StringKey> = {
  PAUSE: "voiceCmd.action.paused",
  RESUME: "voiceCmd.action.resumed",
  NEXT_SLIDE: "voiceCmd.action.nextSlide",
  PREV_SLIDE: "voiceCmd.action.prevSlide",
  REPEAT: "voiceCmd.action.repeat",
  RAISE_HAND: "voiceCmd.action.raiseHand",
  EXPLAIN_SIMPLER: "voiceCmd.action.simpler",
  MUTE: "voiceCmd.action.muted",
  FULLSCREEN: "voiceCmd.action.fullscreen",
  EXTEND: "voiceCmd.action.extend",
};

const SILENCE_RMS_THRESHOLD = 0.022;
const SILENCE_HOLD_MS = 1200;
const MAX_RECORD_MS = 15_000;

/**
 * Universal Brave-proof Voice Command & Spoken Question listener:
 * Records via MediaRecorder + AudioContext AnalyserNode RMS silence detection (auto-stops 1.2s after
 * speech ends or on second click) and transcribes via POST /v1/stt (Groq -> Cloudflare Whisper).
 */
export function useVoiceCommands() {
  const { lessonId, ctx, slides, meta, voice, stt, qa, extendSlides, actions } = usePlayer();
  const { locale } = useLocale();
  const effectiveLang: "en" | "bn" =
    locale === "bn" || meta?.language === "bn" || meta?.language === "banglish" ? "bn" : "en";

  const [lastIntent, setLastIntent] = useState<VoiceCommandIntent["type"] | null>(null);
  const [actionKey, setActionKey] = useState<StringKey | null>(null);
  const [lastHeard, setLastHeard] = useState<string | null>(null);
  const [micError, setMicError] = useState(false);
  const [pttState, setPttState] = useState<"idle" | "recording" | "transcribing">("idle");

  const sessionRef = useRef<{
    recorder: MediaRecorder;
    stream: MediaStream;
    chunks: Blob[];
    startedAt: number;
    audioCtx: AudioContext | null;
    pollTimer: ReturnType<typeof setInterval> | null;
    maxTimer: ReturnType<typeof setTimeout> | null;
  } | null>(null);
  const lastFiredAtRef = useRef(0);
  const heardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const actionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const micErrTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flashHeard = useCallback((phrase: string) => {
    const clean = phrase.trim();
    if (!clean) return;
    setLastHeard(clean.slice(0, 56));
    if (heardTimerRef.current) clearTimeout(heardTimerRef.current);
    heardTimerRef.current = setTimeout(() => setLastHeard(null), 3200);
  }, []);

  const flashAction = useCallback((type: VoiceCommandIntent["type"]) => {
    setLastIntent(type);
    setActionKey(INTENT_FEEDBACK_KEY[type]);
    if (actionTimerRef.current) clearTimeout(actionTimerRef.current);
    actionTimerRef.current = setTimeout(() => setActionKey(null), 2600);
  }, []);

  const flashMicError = useCallback(() => {
    setMicError(true);
    if (micErrTimerRef.current) clearTimeout(micErrTimerRef.current);
    micErrTimerRef.current = setTimeout(() => setMicError(false), 5000);
  }, []);

  const qaMicActive = stt.state !== "idle" || qa.micAllowed;

  const dispatchIntent = useCallback(
    (intent: VoiceCommandIntent) => {
      const now = Date.now();
      if (now - lastFiredAtRef.current < 800) return;
      lastFiredAtRef.current = now;
      flashAction(intent.type);

      switch (intent.type) {
        case "RAISE_HAND":
          actions.raiseHand();
          return;
        case "PAUSE":
          actions.pause();
          return;
        case "RESUME":
          actions.resume();
          return;
        case "MUTE":
          voice.setMuted(true);
          return;
        case "NEXT_SLIDE": {
          const nextIdx = Math.min(slides.length - 1, ctx.pointer.slide_index + 1);
          if (nextIdx !== ctx.pointer.slide_index) actions.seek(nextIdx);
          return;
        }
        case "PREV_SLIDE": {
          const prevIdx = Math.max(0, ctx.pointer.slide_index - 1);
          if (prevIdx !== ctx.pointer.slide_index) actions.seek(prevIdx);
          return;
        }
        case "REPEAT":
          actions.repeatStep();
          return;
        case "EXPLAIN_SIMPLER":
          actions.explainSimpler();
          return;
        case "FULLSCREEN":
          if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("mymentora:toggle-fullscreen"));
          }
          return;
        case "EXTEND":
          void extendSlides();
          return;
      }
    },
    [actions, ctx.pointer.slide_index, extendSlides, slides.length, voice, flashAction],
  );

  const dispatchRef = useRef(dispatchIntent);
  useEffect(() => {
    dispatchRef.current = dispatchIntent;
  }, [dispatchIntent]);

  const askRef = useRef(actions.askOrCommand);
  useEffect(() => {
    askRef.current = actions.askOrCommand;
  }, [actions.askOrCommand]);

  const stopStream = useCallback(() => {
    const cur = sessionRef.current;
    if (!cur) return;
    if (cur.pollTimer) clearInterval(cur.pollTimer);
    if (cur.maxTimer) clearTimeout(cur.maxTimer);
    try {
      if (cur.recorder.state !== "inactive") cur.recorder.stop();
    } catch {
      /* ignore */
    }
    for (const track of cur.stream.getTracks()) track.stop();
    void cur.audioCtx?.close().catch(() => undefined);
    sessionRef.current = null;
  }, []);

  useEffect(() => {
    if (qaMicActive) stopStream();
  }, [qaMicActive, stopStream]);

  useEffect(
    () => () => {
      if (heardTimerRef.current) clearTimeout(heardTimerRef.current);
      if (actionTimerRef.current) clearTimeout(actionTimerRef.current);
      if (micErrTimerRef.current) clearTimeout(micErrTimerRef.current);
      stopStream();
    },
    [stopStream],
  );

  const stopPtt = useCallback(() => {
    const cur = sessionRef.current;
    if (!cur) return;
    if (cur.pollTimer) {
      clearInterval(cur.pollTimer);
      cur.pollTimer = null;
    }
    if (cur.maxTimer) {
      clearTimeout(cur.maxTimer);
      cur.maxTimer = null;
    }
    if (cur.recorder.state !== "inactive") cur.recorder.stop();
  }, []);

  const startPtt = useCallback(async () => {
    if (qaMicActive || pttState !== "idle" || sessionRef.current) return;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      flashMicError();
      return;
    }
    setMicError(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      const mime = pickMime();
      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      let audioCtx: AudioContext | null = null;
      let pollTimer: ReturnType<typeof setInterval> | null = null;
      try {
        const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtor) {
          audioCtx = new AudioCtor();
          const src = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 1024;
          src.connect(analyser);
          const samples = new Float32Array(analyser.fftSize);
          let hasSpoken = false;
          let lastSpeechAt = Date.now();
          pollTimer = setInterval(() => {
            analyser.getFloatTimeDomainData(samples);
            let sum = 0;
            for (let i = 0; i < samples.length; i += 1) {
              const s = samples[i] ?? 0;
              sum += s * s;
            }
            const rms = Math.sqrt(sum / samples.length);
            const now = Date.now();
            if (rms >= SILENCE_RMS_THRESHOLD) {
              hasSpoken = true;
              lastSpeechAt = now;
            } else if (hasSpoken && now - lastSpeechAt >= SILENCE_HOLD_MS) {
              stopPtt();
            }
          }, 120);
        }
      } catch {
        audioCtx = null;
      }

      const maxTimer = setTimeout(() => stopPtt(), MAX_RECORD_MS);
      const session = {
        recorder,
        stream,
        chunks,
        startedAt: Date.now(),
        audioCtx,
        pollTimer,
        maxTimer,
      };
      sessionRef.current = session;

      recorder.onstop = async () => {
        if (session.pollTimer) clearInterval(session.pollTimer);
        if (session.maxTimer) clearTimeout(session.maxTimer);
        for (const t of stream.getTracks()) t.stop();
        void session.audioCtx?.close().catch(() => undefined);
        sessionRef.current = null;

        const dur = Math.min(LIMITS.STT_AUDIO_MAX_MS, Date.now() - session.startedAt);
        if (dur < LIMITS.STT_AUDIO_MIN_MS || chunks.length === 0) {
          setPttState("idle");
          return;
        }
        setPttState("transcribing");
        try {
          const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
          const validId = LessonRefIdSchema.safeParse(lessonId).success;
          const res = await postStt(blob, {
            ...(validId ? { lesson_id: lessonId } : {}),
            language: effectiveLang,
            duration_ms: dur,
          });
          const transcript = res.transcript.trim();
          if (transcript) {
            flashHeard(transcript);
            const parsed = parseVoiceCommand(transcript);
            if (parsed) {
              dispatchRef.current(parsed);
            } else {
              // Spoken question -> submit straight to Tutor Q&A!
              askRef.current(transcript);
            }
          }
        } catch {
          /* ignore transient command STT failure */
        } finally {
          setPttState("idle");
        }
      };

      recorder.start(200);
      setPttState("recording");
    } catch {
      flashMicError();
      setPttState("idle");
    }
  }, [qaMicActive, pttState, lessonId, effectiveLang, flashHeard, flashMicError, stopPtt]);

  const toggle = useCallback(() => {
    setMicError(false);
    if (pttState === "recording") {
      stopPtt();
    } else if (pttState === "idle") {
      void startPtt();
    }
  }, [pttState, startPtt, stopPtt]);

  const status: VoiceCommandStatus =
    pttState === "recording"
      ? "ptt_recording"
      : pttState === "transcribing"
        ? "transcribing"
        : qaMicActive
          ? "muted_qa"
          : "off";

  return {
    enabled: pttState === "recording" || pttState === "transcribing",
    toggle,
    status,
    srSupported: false,
    lastIntent,
    actionKey,
    lastHeard,
    micError,
    startPtt,
    stopPtt,
  };
}
