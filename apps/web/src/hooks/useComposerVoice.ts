// ---- Path: apps/web/src/hooks/useComposerVoice.ts ----
"use client";

import { LIMITS } from "@tutor/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { errorKeyFor, postStt } from "@/lib/api-client";

export type ComposerVoiceState = "idle" | "listening" | "transcribing";

type RecResult = ArrayLike<{ transcript: string; confidence: number }> & { isFinal: boolean };
type MinimalRecognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<RecResult> }) => void) | null;
  onerror: ((e: unknown) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

function recognitionCtor(): (new () => MinimalRecognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => MinimalRecognition;
    webkitSpeechRecognition?: new () => MinimalRecognition;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const pickMime = (): string | undefined =>
  ["audio/webm;codecs=opus", "audio/mp4"].find(
    (m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m),
  );

type Session = {
  recorder: MediaRecorder | null;
  stream: MediaStream | null;
  rec: MinimalRecognition | null;
  chunks: Blob[];
  startedAt: number;
  timer: ReturnType<typeof setTimeout>;
  srText: string;
  srConfidence: number;
  cancelled: boolean;
};

export function useComposerVoice(opts: {
  language: "en" | "bn";
  onTranscript(text: string): void;
  onError(messageKey: string): void;
}) {
  const [state, setState] = useState<ComposerVoiceState>("idle");
  const [interim, setInterim] = useState("");
  const sessionRef = useRef<Session | null>(null);
  const genRef = useRef(0);
  const cbRef = useRef(opts);
  useEffect(() => {
    cbRef.current = opts;
  });

  const cleanupStreams = (s: Session) => {
    clearTimeout(s.timer);
    try {
      s.rec?.abort();
    } catch {
      /* ignore */
    }
    s.stream?.getTracks().forEach((track) => track.stop());
    setInterim("");
  };

  const finalize = useCallback(async (s: Session, myGen: number) => {
    if (s.cancelled) return;
    const dur = Math.min(LIMITS.STT_AUDIO_MAX_MS, Date.now() - s.startedAt);
    const spokenText = s.srText.trim();

    if (dur < LIMITS.STT_AUDIO_MIN_MS && !spokenText) {
      setState("idle");
      cbRef.current.onError("error.stt_too_short");
      return;
    }

    const { language } = cbRef.current;

    if (s.chunks.length === 0) {
      setState("idle");
      if (spokenText) {
        cbRef.current.onTranscript(spokenText);
      } else {
        cbRef.current.onError("error.stt_unsupported");
      }
      return;
    }

    setState("transcribing");
    try {
      const mime = s.recorder?.mimeType || "audio/webm";
      const blob = new Blob(s.chunks, { type: mime });
      const res = await postStt(blob, {
        language,
        duration_ms: Math.max(LIMITS.STT_AUDIO_MIN_MS, dur),
      });
      if (genRef.current !== myGen) return;
      const clean = res.transcript.trim();
      if (clean) cbRef.current.onTranscript(clean);
      else if (spokenText) cbRef.current.onTranscript(spokenText);
      else cbRef.current.onError("error.stt_too_short");
    } catch (err) {
      if (genRef.current !== myGen) return;
      if (spokenText) {
        cbRef.current.onTranscript(spokenText);
      } else {
        cbRef.current.onError(errorKeyFor(err));
      }
    } finally {
      if (genRef.current === myGen) setState("idle");
    }
  }, []);

  const stop = useCallback(() => {
    const s = sessionRef.current;
    if (!s) return;
    sessionRef.current = null;
    if (s.recorder && s.recorder.state !== "inactive") {
      try {
        s.rec?.stop();
      } catch {
        /* ignore */
      }
      s.recorder.stop();
      return;
    }
    cleanupStreams(s);
    void finalize(s, genRef.current);
  }, [finalize]);

  const cancel = useCallback(() => {
    const s = sessionRef.current;
    sessionRef.current = null;
    genRef.current += 1;
    if (s) {
      s.cancelled = true;
      if (s.recorder && s.recorder.state !== "inactive") {
        s.recorder.stop();
      }
      cleanupStreams(s);
    }
    setState("idle");
  }, []);

  const start = useCallback(async () => {
    if (sessionRef.current) return;
    const Ctor = cbRef.current.language === "en" ? recognitionCtor() : null;
    const hasRecorder =
      typeof navigator !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== "undefined";

    if (!hasRecorder && !Ctor) {
      cbRef.current.onError("error.stt_unsupported");
      return;
    }

    let stream: MediaStream | null = null;
    let recorder: MediaRecorder | null = null;
    if (hasRecorder) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        });
        const mime = pickMime();
        recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      } catch {
        if (!Ctor) {
          cbRef.current.onError("error.mic_denied");
          return;
        }
        stream = null;
        recorder = null;
      }
    }

    const myGen = ++genRef.current;
    const s: Session = {
      recorder,
      stream,
      rec: null,
      chunks: [],
      startedAt: Date.now(),
      timer: setTimeout(() => {
        stop();
      }, LIMITS.STT_AUDIO_MAX_MS),
      srText: "",
      srConfidence: 0,
      cancelled: false,
    };
    sessionRef.current = s;

    if (Ctor) {
      try {
        const rec = new Ctor();
        rec.lang = cbRef.current.language === "bn" ? "bn-BD" : "en-US";
        rec.interimResults = true;
        rec.continuous = true;
        rec.onresult = (e) => {
          let finalText = "";
          let partText = "";
          let totalConf = 0;
          let count = 0;
          for (let i = 0; i < e.results.length; i += 1) {
            const res = e.results[i];
            const alt = res?.[0];
            if (!res || !alt) continue;
            if (res.isFinal) {
              finalText += `${alt.transcript} `;
              if (alt.confidence > 0) {
                totalConf += alt.confidence;
                count += 1;
              }
            } else {
              partText += alt.transcript;
            }
          }
          s.srText = finalText.trim();
          s.srConfidence = count > 0 ? totalConf / count : 0.75;
          setInterim(`${finalText}${partText}`.trim());
        };
        rec.onerror = () => {
          /* MediaRecorder remains active as fallback */
        };
        rec.start();
        s.rec = rec;
      } catch {
        s.rec = null;
      }
    }

    if (recorder) {
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) s.chunks.push(e.data);
      };
      recorder.onstop = () => {
        cleanupStreams(s);
        sessionRef.current = null;
        if (!s.cancelled) void finalize(s, myGen);
      };
      recorder.start(250);
    }

    setState("listening");
  }, [finalize, stop]);

  useEffect(() => () => cancel(), [cancel]);

  return { state, interim, start, stop, cancel };
}
