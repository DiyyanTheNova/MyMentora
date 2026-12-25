// ---- Path: apps/web/src/hooks/useLessonPlayer.ts ----
"use client";
import { LIMITS, LessonRefIdSchema } from "@tutor/shared";
import type { GroundingLink, Language, PlaybackContext, PlaybackEffect, PlaybackEvent, QaAnswerMeta, Slide, Step, ToolName } from "@tutor/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { errorKeyFor, extendLesson } from "../lib/api-client";
import type { StringKey } from "../lib/i18n";
import { parseTypedPlaybackCommand } from "../lib/playback/voice-commands";
import { createProgressSync } from "../lib/progress-sync";
import { streamQa } from "../lib/sse-client";
import { bridgeText } from "../lib/tts/bridge";
import { useCircleAsk, type CircleAsk } from "./useCircleAsk";
import { useLessonStream } from "./useLessonStream";
import { usePlayback } from "./usePlayback";
import { useRevealScheduler, type RevealScheduler } from "./useRevealScheduler";
import { useStt, type SttApi } from "./useStt";
import { useVoiceEngine, type VoiceEngine } from "./useVoiceEngine";

export type ChatEntry = {
  id: string;
  role: "student" | "tutor";
  text: string;
  pages: number[];
  ungrounded: boolean;
  groundingLinks?: GroundingLink[];
  illustrationUrl?: string;
  isError?: boolean;
  errorKey?: string;
  retryQuestion?: string;
  confirmKey?: StringKey;
};
export type CaptionState = { text: string; progress: number; pages: number[]; source: "step" | "qa" | "bridge" };
type PendingQuestion = { text: string | undefined; source: "typed" | "voice"; confidence: number | undefined; useSnapshot: boolean };
type RippleFn = (reason: "lesson_start" | "slide_transition") => void;

const EMPTY_CAPTION: CaptionState = { text: "", progress: 0, pages: [], source: "step" };
const INPUT_STATES: ReadonlySet<PlaybackContext["state"]> = new Set(["LISTENING_QA", "WAITING_SOCRATIC_INPUT"]);

const pagesOf = (step: Step): number[] =>
  step.canvas_actions.flatMap((a) => (a.type === "source_citation" ? [a.page] : []));

type Live = {
  lessonId: string;
  language: Language;
  voice: VoiceEngine;
  reveal: RevealScheduler;
  qaReveal: RevealScheduler;
  stt: SttApi;
  circle: CircleAsk;
  getStep(s: number, t: number): Step | undefined;
  onRipple: RippleFn | undefined;
  persist(p: { slide_index: number; step_index: number }): void;
};

export function useLessonPlayer(
  lessonId: string,
  opts: {
    demoLang?: "en" | "bn" | undefined;
    demoSample?: string | undefined;
    onRipple?: RippleFn | undefined;
  } = {},
) {
  /* ───────── UI state owned by the effect runner ───────── */
  const [micEnabled, setMicEnabled] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [subViewOpen, setSubViewOpen] = useState(false);
  const [qaSteps, setQaSteps] = useState<Step[]>([]);
  const [qaCursor, setQaCursor] = useState(0);
  const [chat, setChat] = useState<ChatEntry[]>([]);
  const [qaTools, setQaTools] = useState<Array<{ id: string; tool: ToolName; label: string }>>([]);
  const [qaErrorKey, setQaErrorKey] = useState<string | null>(null);
  const [caption, setCaption] = useState<CaptionState>(EMPTY_CAPTION);
  const [draft, setDraftState] = useState("");
  const [pdfPage, setPdfPage] = useState<number | null>(null);
  const [queuedQuestion, setQueuedQuestion] = useState<string | null>(null);
  const [extending, setExtending] = useState(false);
  const [extendError, setExtendError] = useState(false);

  const qaStepsRef = useRef<Step[]>([]);
  const qaAbort = useRef<AbortController | null>(null);
  const pending = useRef<PendingQuestion | null>(null);
  const queuedSubmitRef = useRef<{ text: string; reveal?: boolean } | null>(null);
  const draftSource = useRef<"typed" | "voice">("typed");
  const draftConfidence = useRef<number | undefined>(undefined);
  const lastCaptionTick = useRef(0);
  const live = useRef<Live | null>(null);

  const reveal = useRevealScheduler();
  const qaReveal = useRevealScheduler();
  const circle = useCircleAsk();
  const progressSync = useMemo(() => createProgressSync(lessonId), [lessonId]);
  useEffect(() => () => progressSync.flush(), [progressSync]);

  const setCaptionProgress = useCallback((p: number) => {
    const now = performance.now();
    if (p < 1 && now - lastCaptionTick.current < 90) return; // ≤ ~11 Hz is plenty for a caption
    lastCaptionTick.current = now;
    setCaption((c) => (c.progress === p ? c : { ...c, progress: p }));
  }, []);

  /* ───────── effect runner (stable; reads everything through refs) ───────── */
  const runEffect = useCallback(
    (effect: PlaybackEffect, dispatch: (e: PlaybackEvent) => void, ctx: PlaybackContext): void => {
      const L = live.current;
      if (!L) return;

      switch (effect.type) {
        case "UNLOCK_AUDIO":
          L.voice.unlock();
          return;

        case "RIPPLE":
          L.onRipple?.(effect.reason);
          return;

        case "PLAY_STEP": {
          const { pointer, epoch } = effect;
          const step = L.getStep(pointer.slide_index, pointer.step_index);
          if (!step) {
            queueMicrotask(() => dispatch({ type: "STEP_AUDIO_ENDED", epoch })); // never deadlock
            return;
          }
          const key = `${epoch}:${pointer.slide_index}:${pointer.step_index}`;
          L.reveal.begin(key, step.canvas_actions);
          setCaption({ text: step.speech_text, progress: 0, pages: pagesOf(step), source: "step" });
          L.voice.speak(
            {
              lessonId: L.lessonId,
              lang: L.language,
              text: step.tts_text ?? step.speech_text,
              ref: { kind: "step", slide_index: pointer.slide_index, step_index: pointer.step_index },
            },
            {
              onProgress: (p) => {
                L.reveal.progress(key, p);
                setCaptionProgress(p);
              },
              // §5.6.3: flush FIRST, then (and only then) tell the machine the step ended.
              onEnded: () => {
                L.reveal.flush(key);
                dispatch({ type: "STEP_AUDIO_ENDED", epoch });
              },
            },
          );
          return;
        }

        case "FLUSH_STEP":
          if (effect.qaStep !== undefined) L.qaReveal.flush();
          else L.reveal.flush();
          return;

        case "CANCEL_AUDIO_AND_TIMERS": // emitted only by SEEK (I-3)
          L.voice.cancel();
          return;

        case "PAUSE_AUDIO":
          L.voice.pauseSpeech();
          return;

        case "RESUME_AUDIO":
          L.voice.resumeSpeech();
          return;

        case "PERSIST_PROGRESS":
          L.persist(effect.pointer);
          return;

        case "OPEN_QA_PANEL":
          setQaErrorKey(null);
          setPanelOpen(true);
          return;

        case "CLOSE_QA_PANEL":
          setPanelOpen(false);
          setDraftState("");
          return;

        case "ENABLE_MIC":
          setMicEnabled(true);
          return;

        case "DISABLE_MIC":
          setMicEnabled(false);
          L.stt.cancel();
          return;

        case "SHOW_PEN":
          return; // the overlay is derived from state === CIRCLING_ANNOTATE

        case "CAPTURE_SNAPSHOT":
          void L.circle.capture().then((ok) => dispatch({ type: "SNAPSHOT_RESULT", ok }));
          return;

        case "CLEAR_STROKES":
          L.circle.clear();
          return;

        case "SEND_QA": {
          const q = pending.current;
          pending.current = null;
          const snap = q?.useSnapshot && ctx.snapshot === "ready" ? L.circle.getSnapshot() : null;
          const text = q?.text;
          const kind = snap ? "circle" : q?.source === "voice" ? "voice" : "text";
          const requestId = effect.requestId;

          const failCurrentQa = (key: string) => {
            setQaErrorKey(key);
            setChat((c) => [
              ...c,
              {
                id: `${requestId}:err`,
                role: "tutor",
                text: "",
                isError: true,
                errorKey: key,
                ...(text ? { retryQuestion: text } : {}),
                pages: [],
                ungrounded: false,
              },
            ]);
            dispatch({ type: "QA_FAILED" });
          };

          qaStepsRef.current = [];
          setQaSteps([]);
          setQaCursor(0);
          L.qaReveal.reset();
          setDraftState("");
          setQaErrorKey(null);
          setChat((c) => [
            ...c,
            { id: `${requestId}:q`, role: "student", text: text ?? "(circled part of the board)", pages: [], ungrounded: false },
          ]);

          const rawMeta = {
            request_id: requestId,
            lesson_id: L.lessonId,
            pointer: ctx.pointer,
            language: L.language,
            context: ctx.qaContext,
            kind,
            ...(text ? { question_text: text } : {}),
            ...(kind === "voice" && q?.confidence !== undefined ? { transcript_confidence: q.confidence } : {}),
            ...(snap
              ? { snapshot: { width: snap.width, height: snap.height, device_pixel_ratio: snap.devicePixelRatio, stroke_count: snap.strokeCount } }
              : {}),
            reveal_solution: effect.reveal,
          };

          qaAbort.current?.abort();
          const ctl = new AbortController();
          qaAbort.current = ctl;
          let done = false;

          const onEvent = (e: Parameters<Parameters<typeof streamQa>[2]>[0]) => {
            if (ctl.signal.aborted) return;
            if (e.event === "qa.step") {
              const n = e.data.n;
              if (qaStepsRef.current[n]) return;
              qaStepsRef.current[n] = e.data.step;
              setQaSteps([...qaStepsRef.current]);
              setChat((c) => {
                const id = `${requestId}:a`;
                const i = c.findIndex((x) => x.id === id);
                const prev = i === -1 ? undefined : c[i];
                const entry: ChatEntry = {
                  id,
                  role: "tutor",
                  text: prev ? `${prev.text} ${e.data.step.speech_text}` : e.data.step.speech_text,
                  pages: prev?.pages ?? [],
                  ungrounded: false,
                };
                return i === -1 ? [...c, entry] : c.map((x, j) => (j === i ? entry : x));
              });
              dispatch({ type: "QA_STEP_BUFFERED" });
            } else if (e.event === "tool_activity") {
              setQaTools((prev) => {
                if (prev.some((x) => x.tool === e.data.tool && x.label === e.data.label)) return prev;
                return [...prev, { id: `${e.data.tool}:${prev.length}`, tool: e.data.tool, label: e.data.label }];
              });
            } else if (e.event === "qa.done") {
              done = true;
              const meta: QaAnswerMeta = e.data.meta;
              setChat((c) =>
                c.map((x) =>
                  x.id === `${requestId}:a`
                    ? {
                        ...x,
                        pages: meta.cited_pages,
                        ungrounded: !meta.grounded_in_source,
                        ...(meta.grounding_links ? { groundingLinks: meta.grounding_links } : {}),
                        ...(meta.illustration_url ? { illustrationUrl: meta.illustration_url } : {}),
                      }
                    : x,
                ),
              );
              dispatch({ type: "QA_DONE", meta });
            } else if (e.event === "error") {
              done = true;
              failCurrentQa(e.data.message_key);
            }
          };

          try {
            void streamQa(rawMeta, snap?.blob ?? null, onEvent, ctl.signal).then(
              () => {
                if (!ctl.signal.aborted && !done) failCurrentQa("error.qa_incomplete");
              },
              (err: unknown) => {
                if (!ctl.signal.aborted) failCurrentQa(errorKeyFor(err));
              },
            );
          } catch {
            failCurrentQa("error.validation_failed"); // Zod rejected the meta before anything was sent
          }
          return;
        }

        case "ABORT_QA_STREAM":
          qaAbort.current?.abort();
          qaAbort.current = null;
          return;

        case "PLAY_QA_STEP": {
          const { n, epoch } = effect;
          const step = qaStepsRef.current[n];
          const rid = ctx.qaRequestId;
          if (!step || !rid) {
            queueMicrotask(() => dispatch({ type: "QA_STEP_ENDED", epoch }));
            return;
          }
          const key = `${epoch}:qa:${n}`;
          setQaCursor(n);
          L.qaReveal.begin(key, step.canvas_actions);
          setCaption({ text: step.speech_text, progress: 0, pages: pagesOf(step), source: "qa" });
          L.voice.speak(
            { lessonId: L.lessonId, lang: L.language, text: step.tts_text ?? step.speech_text, ref: { kind: "qa", request_id: rid, n } },
            {
              onProgress: (p) => {
                L.qaReveal.progress(key, p);
                setCaptionProgress(p);
              },
              onEnded: () => {
                L.qaReveal.flush(key);
                dispatch({ type: "QA_STEP_ENDED", epoch });
              },
            },
          );
          return;
        }

        case "OPEN_SUB_VIEW":
          setSubViewOpen(true);
          return;

        case "CLOSE_SUB_VIEW":
          setSubViewOpen(false);
          return;

        case "PLAY_BRIDGE": {
          const { key, epoch } = effect;
          const text = bridgeText(L.language, key);
          setCaption({ text, progress: 0, pages: [], source: "bridge" });
          L.voice.speak(
            { lessonId: L.lessonId, lang: L.language, text, ref: { kind: "bridge", key } },
            {
              onProgress: setCaptionProgress,
              // hand_ack is non-blocking; only the resume bridge gates the lesson (T32–T34).
              onEnded: () => {
                if (key === "resume") dispatch({ type: "RESUME_BRIDGE_ENDED", epoch });
              },
            },
          );
          return;
        }

        case "SHOW_QA_ERROR":
          setQaErrorKey((k) => k ?? "error.generic");
          return;

        case "SHOW_COMPLETION":
          return; // derived from state === COMPLETED

        default: {
          const unreachable: never = effect;
          return unreachable;
        }
      }
    },
    [setCaptionProgress],
  );

  const { ctx, dispatch, initPointer } = usePlayback(runEffect);
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;

  const stream = useLessonStream({
    lessonId,
    demoLang: opts.demoLang,
    demoSample: opts.demoSample,
    onReady: initPointer,
    onStep: (slideIndex, stepIndex, step) =>
      dispatch({ type: "STEP_BUFFERED", slideIndex, stepIndex, waitForStudent: step.wait_for_student }),
    onDone: (stepCounts) => dispatch({ type: "STREAM_DONE", stepCounts }),
  });

  const language: Language = stream.meta?.language ?? "en";
  const voice = useVoiceEngine(lessonId, language);

  // Hydrate persistent Q&A history when reopening a saved lesson.
  useEffect(() => {
    if (stream.qaHistory.length === 0) return;
    setChat((prev) => {
      const existing = new Set(prev.map((m) => m.id));
      const hydrated: ChatEntry[] = [];
      for (const item of stream.qaHistory) {
        const qId = `${item.request_id}:q`;
        const aId = `${item.request_id}:a`;
        if (!existing.has(qId) && item.question && item.question.trim().length > 0) {
          hydrated.push({
            id: qId,
            role: "student",
            text: item.question,
            pages: [],
            ungrounded: false,
          });
        }
        if (!existing.has(aId) && item.answer_steps.length > 0) {
          const text = item.answer_steps
            .map((s) => s.speech_text.trim())
            .filter(Boolean)
            .join(" ");
          if (text.length > 0) {
            hydrated.push({
              id: aId,
              role: "tutor",
              text,
              pages: item.cited_pages ?? [],
              ungrounded: false,
            });
          }
        }
      }
      if (hydrated.length === 0) return prev;
      return [...hydrated, ...prev];
    });
  }, [stream.qaHistory]);

  // I-2: the mic only opens in an input state, after ENABLE_MIC, and never while audio is playing.
  const micAllowed = micEnabled && !voice.speaking && INPUT_STATES.has(ctx.state);

  const setDraft = useCallback((v: string) => {
    draftSource.current = "typed";
    draftConfidence.current = undefined;
    setDraftState(v);
  }, []);

  const stt = useStt({
    lessonId,
    language,
    allowed: micAllowed,
    onTranscript: (t) => {
      setDraftState(t.text); // always editable before submit (§4.5 STT.2)
      draftSource.current = "voice";
      draftConfidence.current = t.confidence;
    },
    onError: (key) => setQaErrorKey(key),
  });

  live.current = {
    lessonId,
    language,
    voice,
    reveal,
    qaReveal,
    stt,
    circle,
    getStep: stream.getStep,
    onRipple: opts.onRipple,
    persist: progressSync.save,
  };

  // Prefetch the next two steps for the server tier (never while the hand is raised — §4.5).
  const prefetchVoice = voice.prefetch;
  useEffect(() => {
    if (ctx.state !== "TEACHING" || !LessonRefIdSchema.safeParse(lessonId).success) return;
    for (let i = 1; i <= 2; i++) {
      const t = ctx.pointer.step_index + i;
      const step = stream.getStep(ctx.pointer.slide_index, t);
      if (step) {
        prefetchVoice({
          lessonId,
          lang: language,
          text: step.tts_text ?? step.speech_text,
          ref: { kind: "step", slide_index: ctx.pointer.slide_index, step_index: t },
        });
      }
    }
  }, [ctx.state, ctx.pointer.slide_index, ctx.pointer.step_index, stream, prefetchVoice, lessonId, language]);

  /* ───────── actions ───────── */
  const draftTextRef = useRef("");
  draftTextRef.current = draft;

  const submit = useCallback(
    (o: { text?: string; reveal?: boolean } = {}): boolean => {
      const c = ctxRef.current;
      const text = (o.text ?? draftTextRef.current).trim();
      const useSnapshot = c.snapshot === "ready";
      if (!text && !useSnapshot) return false;
      pending.current = {
        text: text || undefined,
        source: o.text !== undefined ? "typed" : draftSource.current,
        confidence: o.text !== undefined ? undefined : draftConfidence.current,
        useSnapshot,
      };
      dispatch({ type: "SUBMIT_QA", requestId: crypto.randomUUID(), reveal: o.reveal === true });
      return true;
    },
    [dispatch],
  );

  // Flush any queued question as soon as the state machine reaches an input state.
  useEffect(() => {
    const queued = queuedSubmitRef.current;
    if (!queued) return;
    if (ctx.state === "TEACHING") {
      dispatch({ type: "RAISE_HAND" });
      return;
    }
    if (INPUT_STATES.has(ctx.state) && ctx.qaRequestId === null && ctx.snapshot !== "capturing") {
      queuedSubmitRef.current = null;
      setQueuedQuestion(null);
      submit(queued);
    }
  }, [ctx.state, ctx.qaRequestId, ctx.snapshot, dispatch, submit]);

  const askOrCommand = useCallback(
    (rawText?: string): boolean => {
      const c = ctxRef.current;
      const text = (rawText ?? draftTextRef.current).trim();
      const useSnapshot = c.snapshot === "ready";
      if (!text && !useSnapshot) return false;

      if (text && !useSnapshot) {
        const cmd = parseTypedPlaybackCommand(text);
        if (cmd) {
          setDraftState("");
          let confirmKey: StringKey | null = null;
          switch (cmd.type) {
            case "PAUSE":
              dispatch({ type: "PAUSE" });
              confirmKey = "qa.cmd.paused";
              break;
            case "RESUME":
              if (c.paused) {
                voice.unlock();
                dispatch({ type: "UNPAUSE" });
              } else if (c.state === "IDLE") {
                voice.unlock();
                dispatch({ type: "START" });
              } else if (c.state === "WAITING_SOCRATIC_INPUT") {
                dispatch({ type: "CONTINUE_LESSON" });
              } else if (c.state === "TEACHING" && !voice.speaking) {
                dispatch({ type: "SEEK", pointer: { ...c.pointer } });
              }
              confirmKey = "qa.cmd.resumed";
              break;
            case "NEXT_SLIDE": {
              const nextIdx = Math.min(stream.slides.length - 1, c.pointer.slide_index + 1);
              if (nextIdx !== c.pointer.slide_index) dispatch({ type: "SEEK", pointer: { slide_index: nextIdx, step_index: 0 } });
              confirmKey = "qa.cmd.next";
              break;
            }
            case "PREV_SLIDE": {
              const prevIdx = Math.max(0, c.pointer.slide_index - 1);
              if (prevIdx !== c.pointer.slide_index) dispatch({ type: "SEEK", pointer: { slide_index: prevIdx, step_index: 0 } });
              confirmKey = "qa.cmd.prev";
              break;
            }
            case "REPEAT":
              dispatch({ type: "SEEK", pointer: { ...c.pointer } });
              confirmKey = "qa.cmd.repeat";
              break;
            case "MUTE": {
              const nextMuted = !voice.muted;
              voice.setMuted(nextMuted);
              confirmKey = nextMuted ? "qa.cmd.muted" : "qa.cmd.unmuted";
              break;
            }
            default:
              break;
          }
          if (confirmKey) {
            const stamp = `${Date.now()}`;
            setChat((prev) => [
              ...prev,
              { id: `${stamp}:cmdq`, role: "student", text, pages: [], ungrounded: false },
              { id: `${stamp}:cmda`, role: "tutor", text: "", confirmKey, pages: [], ungrounded: false },
            ]);
            return true;
          }
        }
      }

      if (INPUT_STATES.has(c.state) && c.qaRequestId === null && c.snapshot !== "capturing") {
        return submit({ ...(text ? { text } : {}) });
      }

      queuedSubmitRef.current = { text };
      setQueuedQuestion(text);
      setDraftState("");
      voice.unlock();
      if (c.state === "IDLE") {
        dispatch({ type: "START" });
        if (stream.slides.length > 0) dispatch({ type: "RAISE_HAND" });
      } else {
        if (c.paused) dispatch({ type: "UNPAUSE" });
        dispatch({ type: "RAISE_HAND" });
      }
      return true;
    },
    [dispatch, voice, stream.slides.length, submit],
  );

  const extendSlides = useCallback(async () => {
    if (extending || stream.slides.length >= LIMITS.MAX_SLIDES) return;
    setExtending(true);
    setExtendError(false);
    try {
      const res = await extendLesson(lessonId, { count: 2 });
      if (res.slides.length > 0) {
        const startIdx = stream.appendSlides(res.slides);
        voice.unlock();
        dispatch({ type: "SEEK", pointer: { slide_index: startIdx, step_index: 0 } });
      }
    } catch {
      setExtendError(true);
    } finally {
      setExtending(false);
    }
  }, [extending, lessonId, stream, voice, dispatch]);

  const slide: Slide | undefined = stream.slides[ctx.pointer.slide_index];
  const actions = useMemo(
    () => ({
      start: () => {
        voice.unlock(); // inside the click handler: audio unlock needs the user gesture
        dispatch({ type: "START" });
      },
      raiseHand: () => {
        const c = ctxRef.current;
        if (c.paused) dispatch({ type: "UNPAUSE" });
        dispatch({ type: "RAISE_HAND" });
      },
      lowerHand: () => {
        queuedSubmitRef.current = null;
        setQueuedQuestion(null);
        dispatch({ type: "CANCEL_QA" });
      },
      openPen: () => {
        const c = ctxRef.current;
        if (c.state === "TEACHING" || c.state === "COMPLETED" || c.state === "ANSWERING_QA") {
          if (c.paused) dispatch({ type: "UNPAUSE" });
          dispatch({ type: "RAISE_HAND" });
        }
        dispatch({ type: "OPEN_PEN" });
      },
      closePen: () => dispatch({ type: "CLOSE_PEN", hasStrokes: circle.strokeCount() > 0 }),
      submit,
      askOrCommand,
      revealSolution: () => submit({ text: "Please show me the full solution.", reveal: true }),
      continueLesson: () => dispatch({ type: "CONTINUE_LESSON" }),
      finishQuiz: () => dispatch({ type: "QUIZ_DONE" }),
      seek: (slideIndex: number) => {
        queuedSubmitRef.current = null;
        setQueuedQuestion(null);
        dispatch({ type: "SEEK", pointer: { slide_index: slideIndex, step_index: 0 } });
      },
      pause: () => {
        dispatch({ type: "PAUSE" });
      },
      resume: () => {
        const c = ctxRef.current;
        voice.unlock();
        if (c.paused) {
          dispatch({ type: "UNPAUSE" });
          return;
        }
        if (c.state === "IDLE") {
          dispatch({ type: "START" });
        } else if (c.state === "LISTENING_QA") {
          dispatch({ type: "CANCEL_QA" });
        } else if (c.state === "WAITING_SOCRATIC_INPUT") {
          dispatch({ type: "CONTINUE_LESSON" });
        } else if (c.state === "COMPLETED") {
          dispatch({ type: "SEEK", pointer: { slide_index: 0, step_index: 0 } });
        } else if (c.state === "TEACHING" && !voice.speaking) {
          dispatch({ type: "SEEK", pointer: { ...c.pointer } });
        }
      },
      repeatStep: () => {
        const c = ctxRef.current;
        dispatch({ type: "SEEK", pointer: { ...c.pointer } });
      },
      explainSimpler: () => {
        const c = ctxRef.current;
        const promptText = "Explain this step in simpler terms.";
        if (INPUT_STATES.has(c.state)) {
          submit({ text: promptText });
        } else {
          queuedSubmitRef.current = { text: promptText };
          setQueuedQuestion(promptText);
          if (c.paused) dispatch({ type: "UNPAUSE" });
          dispatch({ type: "RAISE_HAND" });
        }
      },
      /** Whiteboard onAnswer: a `confirm` check moves on; choice/free-text checks evaluate via Tutor Q&A from any state. */
      answerCheck: (actionId: string, value: string) => {
        const c = ctxRef.current;
        const cur = stream.slides[c.pointer.slide_index]?.steps[c.pointer.step_index];
        const a = cur?.canvas_actions.find((x) => x.id === actionId);
        if (a?.type === "check_for_understanding" && a.response_kind === "confirm") {
          if (c.state === "WAITING_SOCRATIC_INPUT") dispatch({ type: "CONTINUE_LESSON" });
          else if (c.paused) dispatch({ type: "UNPAUSE" });
        } else {
          askOrCommand(value);
        }
      },
    }),
    [dispatch, voice, circle, submit, askOrCommand, stream.slides],
  );

  const subSlide: Slide | null = useMemo(
    () => (qaSteps.length > 0 ? { id: "qa", title: "Side note", source_pages: [], steps: qaSteps } : null),
    [qaSteps],
  );

  const circleBusy = ctx.snapshot === "capturing";
  return {
    lessonId,
    ctx,
    stream,
    meta: stream.meta,
    slides: stream.slides,
    slide,
    revealed: ctx.state === "IDLE" ? undefined : reveal.revealed,
    stepProgress: ctx.state === "IDLE" ? 1 : reveal.stepProgress,
    sub: {
      open: subViewOpen,
      slide: subSlide,
      stepIndex: Math.max(0, Math.min(qaCursor, qaSteps.length - 1)),
      revealed: qaReveal.revealed,
      stepProgress: qaReveal.stepProgress,
    },
    caption,
    toolActivities: [...stream.toolActivities, ...qaTools],
    voice,
    stt,
    circle,
    qa: {
      panelOpen,
      micAllowed,
      draft,
      setDraft,
      errorKey: qaErrorKey,
      dismissError: () => setQaErrorKey(null),
      chat,
      queuedQuestion,
      canSendPrompt: !circleBusy && (draft.trim().length > 0 || ctx.snapshot === "ready"),
      canSubmit:
        INPUT_STATES.has(ctx.state) &&
        ctx.qaRequestId === null &&
        !circleBusy &&
        (draft.trim().length > 0 || ctx.snapshot === "ready"),
      maxChars: LIMITS.QA_TEXT_MAX,
    },
    pdfPage,
    openPage: (p: number) => setPdfPage(p),
    closePage: () => setPdfPage(null),
    extending,
    extendError,
    canExtend: stream.slides.length > 0 && stream.slides.length < LIMITS.MAX_SLIDES && stream.status === "done",
    extendSlides,
    actions,
  };
}
export type Player = ReturnType<typeof useLessonPlayer>;
