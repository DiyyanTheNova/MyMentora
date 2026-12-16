// ---- Path: apps/web/src/hooks/useStt.ts ----
"use client";
import { LIMITS, LessonRefIdSchema } from "@tutor/shared";
import type { Language } from "@tutor/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { errorKeyFor, postStt } from "../lib/api-client";

export type SttState = "idle" | "recording" | "transcribing";
export type Transcript = { text: string; confidence: number; source: "browser" | "server" };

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
  const w = window as unknown as {
    SpeechRecognition?: new () => MinimalRecognition;
    webkitSpeechRecognition?: new () => MinimalRecognition;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}
const pickMime = (): string | undefined =>
  ["audio/webm;codecs=opus", "audio/mp4"].find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m));

type Session = {
  recorder: MediaRecorder;
  stream: MediaStream;
  rec: MinimalRecognition | null;
  chunks: Blob[];
  startedAt: number;
  timer: ReturnType<typeof setTimeout>;
  srText: string;
  srConfidence: number;
  cancelled: boolean;
};

type Opts = {
  lessonId: string;
  language: Language;
  /** I-2: mic only while the machine allows it AND no audio is playing. */
  allowed: boolean;
  onTranscript(t: Transcript): void;
  onError(messageKey: string): void;
};

export function useStt(o: Opts) {
  const [state, setState] = useState<SttState>("idle");
  const [interim, setInterim] = useState("");
  const session = useRef<Session | null>(null);
  const gen = useRef(0);
  const cb = useRef(o);
  useEffect(() => {
    cb.current = o;
  });

  const finish = useCallback(async (s: Session, myGen: number) => {
    const dur = Math.min(LIMITS.STT_AUDIO_MAX_MS, Date.now() - s.startedAt);
    if (dur < LIMITS.STT_AUDIO_MIN_MS) {
      setState("idle");
      cb.current.onError("error.stt_too_short");
      return;
    }
    const { language, lessonId } = cb.current;
    setState("transcribing");
    try {
      const blob = new Blob(s.chunks, { type: s.recorder.mimeType || "audio/webm" });
      const validId = LessonRefIdSchema.safeParse(lessonId).success;
      const res = await postStt(blob, {
        ...(validId ? { lesson_id: lessonId } : {}),
        language,
        duration_ms: dur,
      });
      if (gen.current === myGen) {
        const clean = res.transcript.trim();
        if (clean) cb.current.onTranscript({ text: clean, confidence: res.confidence, source: "server" });
        else if (s.srText) cb.current.onTranscript({ text: s.srText, confidence: s.srConfidence, source: "browser" });
        else cb.current.onError("error.stt_too_short");
      }
    } catch (e) {
      if (gen.current !== myGen) return;
      if (s.srText) cb.current.onTranscript({ text: s.srText, confidence: s.srConfidence, source: "browser" });
      else cb.current.onError(errorKeyFor(e)); // R-15: the text drawer remains the input
    } finally {
      if (gen.current === myGen) setState("idle");
    }
  }, []);

  const begin = useCallback(async () => {
    if (session.current || !cb.current.allowed) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      cb.current.onError("error.stt_unsupported");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      cb.current.onError("error.mic_denied");
      return;
    }
    if (!cb.current.allowed || session.current) {
      stream.getTracks().forEach((t) => t.stop()); // state changed while the permission prompt was open
      return;
    }
    const mime = pickMime();
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const myGen = ++gen.current;
    const s: Session = {
      recorder,
      stream,
      rec: null,
      chunks: [],
      startedAt: Date.now(),
      timer: setTimeout(() => {
        if (recorder.state !== "inactive") recorder.stop(); // hard stop at 30 s
      }, LIMITS.STT_AUDIO_MAX_MS),
      srText: "",
      srConfidence: 0,
      cancelled: false,
    };
    session.current = s;

    const Ctor = cb.current.language === "en" ? recognitionCtor() : null;
    if (Ctor) {
      try {
        const rec = new Ctor();
        rec.lang = "en-US";
        rec.interimResults = true;
        rec.continuous = true;
        rec.onresult = (e) => {
          let fin = "";
          let part = "";
          let conf = 0;
          let n = 0;
          for (let i = 0; i < e.results.length; i++) {
            const r = e.results[i];
            const alt = r?.[0];
            if (!r || !alt) continue;
            if (r.isFinal) {
              fin += alt.transcript;
              conf += alt.confidence;
              n += 1;
            } else {
              part += alt.transcript;
            }
          }
          s.srText = fin.trim();
          s.srConfidence = n > 0 ? conf / n : 0;
          setInterim(`${fin}${part}`.trim());
        };
        rec.onerror = () => undefined;
        rec.start();
        s.rec = rec;
      } catch {
        s.rec = null;
      }
    }

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) s.chunks.push(e.data);
    };
    recorder.onstop = () => {
      clearTimeout(s.timer);
      s.stream.getTracks().forEach((t) => t.stop());
      session.current = null;
      setInterim("");
      if (s.cancelled) {
        setState("idle");
        return;
      }
      void finish(s, myGen);
    };
    recorder.start();
    setState("recording");
  }, [finish]);

  const stop = useCallback(() => {
    const s = session.current;
    if (!s) return;
    try {
      s.rec?.stop();
    } catch {
      /* ignore */
    }
    if (s.recorder.state !== "inactive") s.recorder.stop();
  }, []);

  /** DISABLE_MIC / unmount: discard everything. */
  const cancel = useCallback(() => {
    gen.current += 1;
    const s = session.current;
    if (s) {
      s.cancelled = true;
      try {
        s.rec?.abort();
      } catch {
        /* ignore */
      }
      if (s.recorder.state !== "inactive") s.recorder.stop();
    }
    setState("idle");
    setInterim("");
  }, []);

  useEffect(() => cancel, [cancel]);

  const supported =
    typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
  return { state, interim, supported, start: () => void begin(), stop, cancel };
}
export type SttApi = ReturnType<typeof useStt>;
