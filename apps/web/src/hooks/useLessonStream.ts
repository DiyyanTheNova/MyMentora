// ---- Path: apps/web/src/hooks/useLessonStream.ts ----
"use client";
import { getDemoLesson, goldenFor, resolveDemoSlug, resolveSampleMode, UuidSchema, type Language, type LessonDetailResponse, type Mode, type PlaybackPointer, type PublicLessonProtocol, type QaHistoryItem, type Slide, type SlideHeader, type SseEvent, type Step, type ToolName } from "@tutor/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { errorKeyFor, getLesson, retryLesson } from "../lib/api-client";
import { playUiSound } from "../lib/audio/ui-sounds";
import { loadResume } from "../lib/session-resume";
import { connectLessonStream } from "../lib/sse-client";

export type StreamStatus = "loading" | "streaming" | "done" | "error";
export type LessonMetaState = { lessonId: string; title: string; mode: Mode; language: Language; fixture: boolean };
export type PhaseState = { phase: "ingest" | "ocr" | "embed" | "plan" | "steps"; progress: number } | null;

type Opts = {
  lessonId: string;
  demoLang?: "en" | "bn" | undefined;
  demoSample?: string | undefined;
  onReady(pointer: PlaybackPointer): void;
  onStep(slideIndex: number, stepIndex: number, step: Step): void;
  onDone(stepCounts: number[]): void;
};

export function useLessonStream(opts: Opts) {
  const cb = useRef(opts);
  useEffect(() => {
    cb.current = opts;
  });

  // Content store is mutated synchronously (before the machine hears about a step); state is for rendering.
  const headers = useRef<(SlideHeader | undefined)[]>([]);
  const steps = useRef<Step[][]>([]);
  const [slides, setSlides] = useState<Slide[]>([]);
  const [status, setStatus] = useState<StreamStatus>("loading");
  const [phase, setPhase] = useState<PhaseState>(null);
  const [meta, setMeta] = useState<LessonMetaState | null>(null);
  const [qaHistory, setQaHistory] = useState<QaHistoryItem[]>([]);
  const [toolActivities, setToolActivities] = useState<Array<{ id: string; tool: ToolName; label: string }>>([]);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [errorObj, setErrorObj] = useState<unknown>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retryRequestedRef = useRef(false);
  const chimePlayedRef = useRef(false);

  const getStep = useCallback((s: number, t: number): Step | undefined => steps.current[s]?.[t], []);
  const retry = useCallback(() => {
    retryRequestedRef.current = true;
    setAttempt((a) => a + 1);
  }, []);

  useEffect(() => {
    const { lessonId } = opts;
    const ctl = new AbortController();
    let stopStream: (() => void) | null = null;
    headers.current = [];
    steps.current = [];
    setSlides([]);
    setQaHistory([]);
    setStatus("loading");
    setErrorKey(null);
    setErrorObj(null);
    chimePlayedRef.current = false;

    const rebuild = () => {
      const out: Slide[] = [];
      headers.current.forEach((h, i) => {
        if (h) out[i] = { ...h, steps: steps.current[i] ?? [] };
      });
      setSlides(out);
    };
    const storeHeader = (i: number, h: SlideHeader) => {
      headers.current[i] = h;
      rebuild();
    };
    const storeStep = (si: number, ti: number, step: Step) => {
      const arr = (steps.current[si] ??= []);
      if (arr[ti]) return; // replay after reconnect
      arr[ti] = step;
      rebuild();
      cb.current.onStep(si, ti, step);
    };
    const finish = (fromLiveStream = false) => {
      setStatus("done");
      if (fromLiveStream && !chimePlayedRef.current) {
        chimePlayedRef.current = true;
        playUiSound("chime");
      }
      cb.current.onDone(steps.current.map((s) => s.length));
    };
    const fail = (key: string, rawErr: unknown = null) => {
      setErrorKey(key);
      setErrorObj(rawErr);
      setStatus("error");
    };

    const ingestProtocol = (p: PublicLessonProtocol) => {
      p.slides.forEach((slide, si) => {
        const { steps: st, ...header } = slide;
        headers.current[si] = header;
        steps.current[si] = [];
        st.forEach((step, ti) => {
          (steps.current[si] ??= [])[ti] = step;
        });
      });
      rebuild();
      p.slides.forEach((slide, si) => slide.steps.forEach((step, ti) => cb.current.onStep(si, ti, step)));
      finish();
    };

    const onEvent = (e: SseEvent) => {
      switch (e.event) {
        case "lesson.status":
          setReconnecting(false);
          setPhase({ phase: e.data.phase, progress: e.data.progress });
          return;
        case "lesson.meta":
          setMeta({ lessonId, title: e.data.title, mode: e.data.mode, language: e.data.language, fixture: e.data.fixture });
          return;
        case "slide":
          setReconnecting(false);
          storeHeader(e.data.slide_index, e.data.slide);
          return;
        case "step":
          setReconnecting(false);
          storeStep(e.data.slide_index, e.data.step_index, e.data.step);
          return;
        case "lesson.done":
          finish(true);
          return;
        case "tool_activity":
          setToolActivities((prev) => {
            if (prev.some((x) => x.tool === e.data.tool && x.label === e.data.label)) return prev;
            return [...prev, { id: `${e.data.tool}:${prev.length}`, tool: e.data.tool, label: e.data.label }];
          });
          return;
        case "error":
          if (!e.data.retryable) fail(e.data.message_key);
          return;
        default:
          return; // ping, qa.*
      }
    };

    const demoSlug = resolveDemoSlug(lessonId);
    if (demoSlug) {
      const demo = getDemoLesson(demoSlug);
      const base = demo.protocol;
      const lang: Language = demo.meta.language === "bn" ? "bn" : (opts.demoLang ?? base.language);
      setMeta({ lessonId, title: base.title, mode: base.mode, language: lang, fixture: true });
      cb.current.onReady(loadResume(lessonId) ?? { slide_index: 0, step_index: 0 });
      ingestProtocol(base);
      return;
    }

    const sampleMode = resolveSampleMode(lessonId);
    if (sampleMode) {
      const base = goldenFor(sampleMode);
      const lang: Language = opts.demoLang ?? base.language;
      setMeta({ lessonId, title: base.title, mode: base.mode, language: lang, fixture: true });
      cb.current.onReady(loadResume(lessonId) ?? { slide_index: 0, step_index: 0 });
      ingestProtocol(base);
      return;
    }

    void (async () => {
      try {
        const shouldRetry = retryRequestedRef.current;
        retryRequestedRef.current = false;
        const detail: LessonDetailResponse = shouldRetry
          ? await retryLesson(lessonId, ctl.signal)
          : await getLesson(lessonId, ctl.signal);
        if (ctl.signal.aborted) return;
        setMeta({ lessonId, title: detail.title, mode: detail.mode, language: detail.language, fixture: detail.fixture });
        if (detail.qa_history && detail.qa_history.length > 0) {
          setQaHistory(detail.qa_history);
        }
        cb.current.onReady(loadResume(lessonId) ?? detail.progress);
        if (detail.status === "failed") return fail("error.generation_failed");
        if (detail.status === "ready") {
          if (detail.protocol) return ingestProtocol(detail.protocol); // zero model calls, no SSE
          return fail("error.generation_failed");
        }
        setStatus("streaming");
        stopStream = connectLessonStream({
          lessonId,
          onEvent,
          onFatal: fail,
          onReconnecting: () => setReconnecting(true),
        });
      } catch (e) {
        if (!ctl.signal.aborted) fail(errorKeyFor(e), e);
      }
    })();

    return () => {
      ctl.abort();
      stopStream?.();
    };
    // opts is read through `cb`; only the lesson id, demo language, or explicit retry restarts the stream.
  }, [opts.lessonId, opts.demoLang, attempt]);

  const appendSlides = useCallback((newSlides: Slide[]) => {
    const startIdx = headers.current.length;
    newSlides.forEach((slide, offset) => {
      const si = startIdx + offset;
      const { steps: st, ...header } = slide;
      headers.current[si] = header;
      steps.current[si] = [];
      st.forEach((step, ti) => {
        (steps.current[si] ??= [])[ti] = step;
      });
    });
    const out: Slide[] = [];
    headers.current.forEach((h, i) => {
      if (h) out[i] = { ...h, steps: steps.current[i] ?? [] };
    });
    setSlides(out);
    newSlides.forEach((slide, offset) => {
      const si = startIdx + offset;
      slide.steps.forEach((step, ti) => cb.current.onStep(si, ti, step));
    });
    cb.current.onDone(steps.current.map((s) => s.length));
    return startIdx;
  }, []);

  const hasPdf = slides.some((s) => s.source_pages.length > 0);
  return {
    status,
    phase,
    meta,
    slides,
    qaHistory,
    toolActivities,
    errorKey,
    errorObj,
    reconnecting,
    hasPdf,
    canRetry: UuidSchema.safeParse(opts.lessonId).success,
    retry,
    appendSlides,
    getStep,
  };
}
