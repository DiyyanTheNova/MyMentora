// ---- Path: /packages/shared/src/playback/machine.ts ----
import type { PlaybackPointer } from "../schemas/common";
import type { PlaybackContext, PlaybackEffect, PlaybackEvent } from "./types";

/**
 * PURE reducer: (ctx, event) => { ctx, effects[] }. No timers, no DOM, no I/O.
 * Comments `Tn` / `R-nn` / `I-n` refer to ARCHITECTURE.md §5.
 */
export type ReduceResult = { ctx: PlaybackContext; effects: PlaybackEffect[] };

type Next = { kind: "step"; pointer: PlaybackPointer } | { kind: "pending" } | { kind: "end" };

/* ───────────── helpers ───────────── */

const same = (ctx: PlaybackContext): ReduceResult => ({ ctx, effects: [] });
const out = (ctx: PlaybackContext, effects: PlaybackEffect[]): ReduceResult => ({ ctx, effects });
const keyOf = (p: PlaybackPointer): string => `${p.slide_index}:${p.step_index}`;
const countOf = (ctx: PlaybackContext, slide: number): number => ctx.bufferedSteps[slide] ?? 0;

export function isBuffered(ctx: PlaybackContext, p: PlaybackPointer): boolean {
  return countOf(ctx, p.slide_index) > p.step_index;
}

/**
 * Next step after `p`: (slide, step+1) if buffered, else (slide+1, 0) if that slide has begun,
 * else END (only when the stream is done) or "pending" (stream still running).
 */
export function nextOf(ctx: PlaybackContext, p: PlaybackPointer): Next {
  if (p.step_index + 1 < countOf(ctx, p.slide_index)) {
    return { kind: "step", pointer: { slide_index: p.slide_index, step_index: p.step_index + 1 } };
  }
  if (countOf(ctx, p.slide_index + 1) > 0) {
    return { kind: "step", pointer: { slide_index: p.slide_index + 1, step_index: 0 } };
  }
  return ctx.streamDone ? { kind: "end" } : { kind: "pending" };
}

export function createInitialContext(pointer: PlaybackPointer = { slide_index: 0, step_index: 0 }): PlaybackContext {
  return {
    state: "IDLE",
    epoch: 0,
    pointer: { ...pointer },
    resumePointer: null,
    resumeEnd: false,
    returnTo: null,
    qaContext: "raise_hand",
    startRequested: false,
    paused: false,
    starved: false,
    streamDone: false,
    bufferedSteps: [],
    waitSteps: [],
    penRequested: false,
    cancelRequested: false,
    followUpRequested: false,
    snapshot: "none",
    qaRequestId: null,
    qaStepsBuffered: 0,
    qaStepsPlayed: 0,
    qaPlaying: false,
    qaDone: false,
    qaMeta: null,
    hintLevel: 0,
  };
}

/** I-5: the resume target is captured ONCE per cycle. If the next step is unknown yet, it is resolved lazily from `pointer`. */
function captureResume(ctx: PlaybackContext): Pick<PlaybackContext, "resumePointer" | "resumeEnd"> {
  if (ctx.resumePointer !== null || ctx.resumeEnd) {
    return { resumePointer: ctx.resumePointer, resumeEnd: ctx.resumeEnd };
  }
  const n = nextOf(ctx, ctx.pointer);
  if (n.kind === "step") return { resumePointer: n.pointer, resumeEnd: false };
  if (n.kind === "end") return { resumePointer: null, resumeEnd: true };
  return { resumePointer: null, resumeEnd: false };
}

function resolveResume(ctx: PlaybackContext): Next {
  if (ctx.resumePointer !== null) {
    return isBuffered(ctx, ctx.resumePointer) ? { kind: "step", pointer: ctx.resumePointer } : { kind: "pending" };
  }
  if (ctx.resumeEnd) return { kind: "end" };
  return nextOf(ctx, ctx.pointer);
}

/** Resets everything tied to one raise-hand / Q&A cycle. */
function clearCycle(ctx: PlaybackContext): PlaybackContext {
  return {
    ...ctx,
    paused: false,
    resumePointer: null,
    resumeEnd: false,
    returnTo: null,
    penRequested: false,
    cancelRequested: false,
    followUpRequested: false,
    snapshot: "none",
    qaRequestId: null,
    qaStepsBuffered: 0,
    qaStepsPlayed: 0,
    qaPlaying: false,
    qaDone: false,
    qaMeta: null,
  };
}

function advance(ctx: PlaybackContext, pointer: PlaybackPointer, prefix: PlaybackEffect[]): ReduceResult {
  const effects: PlaybackEffect[] = [
    ...prefix,
    { type: "PERSIST_PROGRESS", pointer },
    { type: "PLAY_STEP", pointer, epoch: ctx.epoch },
  ];
  if (pointer.slide_index !== ctx.pointer.slide_index) effects.push({ type: "RIPPLE", reason: "slide_transition" });
  return out({ ...ctx, state: "TEACHING", pointer, starved: false, paused: false }, effects);
}

function startLesson(ctx: PlaybackContext): ReduceResult {
  return out({ ...ctx, state: "TEACHING", startRequested: false, starved: false, paused: false }, [
    { type: "UNLOCK_AUDIO" },
    { type: "RIPPLE", reason: "lesson_start" },
    { type: "PLAY_STEP", pointer: ctx.pointer, epoch: ctx.epoch },
  ]);
}

/* ───────────── buffers (T37) ───────────── */

function withStepBuffered(ctx: PlaybackContext, ev: Extract<PlaybackEvent, { type: "STEP_BUFFERED" }>): PlaybackContext {
  const counts = ctx.bufferedSteps.slice();
  while (counts.length <= ev.slideIndex) counts.push(0);
  counts[ev.slideIndex] = Math.max(counts[ev.slideIndex] ?? 0, ev.stepIndex + 1);
  const k = `${ev.slideIndex}:${ev.stepIndex}`;
  const waitSteps = ev.waitForStudent && !ctx.waitSteps.includes(k) ? [...ctx.waitSteps, k] : ctx.waitSteps;
  return { ...ctx, bufferedSteps: counts, waitSteps };
}

function withStreamDone(ctx: PlaybackContext, ev: Extract<PlaybackEvent, { type: "STREAM_DONE" }>): PlaybackContext {
  const counts = ctx.bufferedSteps.slice();
  ev.stepCounts.forEach((c, i) => {
    while (counts.length <= i) counts.push(0);
    counts[i] = Math.max(counts[i] ?? 0, c);
  });
  return { ...ctx, bufferedSteps: counts, streamDone: true };
}

function afterBufferChange(ctx: PlaybackContext): ReduceResult {
  // T3: first step arrived after START was requested.
  if (ctx.state === "IDLE" && ctx.startRequested && isBuffered(ctx, ctx.pointer)) return startLesson(ctx);
  // T6 -> T5/T7: the awaited step arrived (or the stream ended) while starved. R-06: no playback outside TEACHING/RESUMING.
  if (ctx.state === "TEACHING" && ctx.starved) {
    const n = nextOf(ctx, ctx.pointer);
    if (n.kind === "step") return advance(ctx, n.pointer, []);
    if (n.kind === "end") {
      return out({ ...ctx, state: "COMPLETED", starved: false, resumePointer: null, resumeEnd: false }, [{ type: "SHOW_COMPLETION" }]);
    }
  }
  return out(ctx, []);
}

/* ───────────── per-state handlers ───────────── */

function idle(ctx: PlaybackContext, ev: PlaybackEvent): ReduceResult {
  if (ev.type === "START") {
    if (isBuffered(ctx, ctx.pointer)) return startLesson(ctx); // T1
    return out({ ...ctx, startRequested: true }, []); // T2
  }
  return same(ctx);
}

function teaching(ctx: PlaybackContext, ev: PlaybackEvent): ReduceResult {
  switch (ev.type) {
    case "STEP_AUDIO_ENDED": {
      if (ctx.starved) return same(ctx);
      const flush: PlaybackEffect = { type: "FLUSH_STEP", pointer: ctx.pointer };
      if (ctx.waitSteps.includes(keyOf(ctx.pointer))) {
        // T4
        return out(
          { ...ctx, state: "WAITING_SOCRATIC_INPUT", qaContext: "socratic_reply", returnTo: "WAITING_SOCRATIC_INPUT" },
          [flush, { type: "ENABLE_MIC" }, { type: "PERSIST_PROGRESS", pointer: ctx.pointer }],
        );
      }
      const n = nextOf(ctx, ctx.pointer);
      if (n.kind === "step") return advance(ctx, n.pointer, [flush]); // T5
      if (n.kind === "pending") return out({ ...ctx, starved: true }, [flush]); // T6
      // T7
      return out({ ...ctx, state: "COMPLETED", resumePointer: null, resumeEnd: false }, [flush, { type: "SHOW_COMPLETION" }]);
    }

    case "RAISE_HAND": {
      // T8 — I-3: NO audio/timer cancel. The current step finishes speaking first.
      const base: PlaybackContext = {
        ...ctx,
        ...captureResume(ctx),
        penRequested: false,
        cancelRequested: false,
        followUpRequested: false,
      };
      if (ctx.starved) {
        // Defensive: nothing is speaking, so no STEP_AUDIO_ENDED will ever come. Go straight to listening.
        return out({ ...base, state: "LISTENING_QA", starved: false, qaContext: "raise_hand", returnTo: "LISTENING_QA" }, [
          { type: "PERSIST_PROGRESS", pointer: ctx.pointer },
          { type: "OPEN_QA_PANEL" },
          { type: "ENABLE_MIC" },
          { type: "PLAY_BRIDGE", key: "hand_ack", epoch: ctx.epoch },
        ]);
      }
      return out({ ...base, state: "HAND_RAISED_FINISHING_STEP" }, [
        { type: "PERSIST_PROGRESS", pointer: ctx.pointer },
        { type: "OPEN_QA_PANEL" },
      ]);
    }

    case "SEEK": {
      // T9 — student-initiated navigation only; the target must already be buffered.
      if (!isBuffered(ctx, ev.pointer)) return same(ctx);
      const epoch = ctx.epoch + 1;
      return out({ ...ctx, epoch, pointer: ev.pointer, starved: false, paused: false }, [
        { type: "CANCEL_AUDIO_AND_TIMERS" },
        { type: "PERSIST_PROGRESS", pointer: ev.pointer },
        { type: "PLAY_STEP", pointer: ev.pointer, epoch },
      ]);
    }

    default:
      return same(ctx);
  }
}

function handRaised(ctx: PlaybackContext, ev: PlaybackEvent): ReduceResult {
  switch (ev.type) {
    case "RAISE_HAND":
      return same(ctx); // T10
    case "OPEN_PEN":
      return out({ ...ctx, penRequested: true }, []); // T11
    case "CANCEL_QA":
      return out({ ...ctx, cancelRequested: true }, []); // T12
    case "STEP_AUDIO_ENDED": {
      const flush: PlaybackEffect = { type: "FLUSH_STEP", pointer: ctx.pointer };
      const cleared: PlaybackContext = { ...ctx, penRequested: false, cancelRequested: false };
      if (ctx.cancelRequested) {
        // T13
        return out({ ...cleared, state: "RESUMING" }, [
          flush,
          { type: "CLOSE_QA_PANEL" },
          { type: "PLAY_BRIDGE", key: "resume", epoch: ctx.epoch },
        ]);
      }
      if (ctx.penRequested) {
        // T14
        return out({ ...cleared, state: "CIRCLING_ANNOTATE", returnTo: "LISTENING_QA", qaContext: "raise_hand" }, [
          flush,
          { type: "SHOW_PEN" },
        ]);
      }
      // T15
      return out({ ...cleared, state: "LISTENING_QA", qaContext: "raise_hand", returnTo: "LISTENING_QA" }, [
        flush,
        { type: "ENABLE_MIC" },
        { type: "PLAY_BRIDGE", key: "hand_ack", epoch: ctx.epoch },
      ]);
    }
    default:
      return same(ctx);
  }
}

/** LISTENING_QA and WAITING_SOCRATIC_INPUT share most behavior. */
function inputState(ctx: PlaybackContext, ev: PlaybackEvent): ReduceResult {
  const here = ctx.state === "WAITING_SOCRATIC_INPUT" ? "WAITING_SOCRATIC_INPUT" : "LISTENING_QA";
  switch (ev.type) {
    case "OPEN_PEN": // T16 / T30
      return out({ ...ctx, state: "CIRCLING_ANNOTATE", returnTo: here }, [{ type: "DISABLE_MIC" }, { type: "SHOW_PEN" }]);

    case "SNAPSHOT_RESULT": // T19
      if (ctx.snapshot !== "capturing") return same(ctx);
      return out({ ...ctx, snapshot: ev.ok ? "ready" : "failed" }, []);

    case "SUBMIT_QA": {
      // T20 / R-10
      if (ctx.qaRequestId !== null || ctx.snapshot === "capturing") return same(ctx);
      return out(
        {
          ...ctx,
          state: "ANSWERING_QA",
          paused: false,
          qaRequestId: ev.requestId,
          qaContext: here === "WAITING_SOCRATIC_INPUT" ? "socratic_reply" : "raise_hand",
          returnTo: here,
          qaStepsBuffered: 0,
          qaStepsPlayed: 0,
          qaPlaying: false,
          qaDone: false,
          qaMeta: null,
          followUpRequested: false,
        },
        [
          { type: "DISABLE_MIC" },
          { type: "SEND_QA", requestId: ev.requestId, reveal: ev.reveal === true && here === "WAITING_SOCRATIC_INPUT" },
          { type: "OPEN_SUB_VIEW" },
        ],
      );
    }

    case "CANCEL_QA": // T21
      if (ctx.state !== "LISTENING_QA") return same(ctx);
      return out({ ...ctx, state: "RESUMING" }, [
        { type: "CLEAR_STROKES" },
        { type: "CLOSE_QA_PANEL" },
        { type: "DISABLE_MIC" },
        { type: "PLAY_BRIDGE", key: "resume", epoch: ctx.epoch },
      ]);

    case "CONTINUE_LESSON": // T31
    case "QUIZ_DONE":
      if (ctx.state !== "WAITING_SOCRATIC_INPUT") return same(ctx);
      return out({ ...ctx, state: "RESUMING", ...captureResume(ctx) }, [
        { type: "CLOSE_QA_PANEL" },
        { type: "DISABLE_MIC" },
        { type: "PLAY_BRIDGE", key: "resume", epoch: ctx.epoch },
      ]);

    default:
      return same(ctx);
  }
}

function circling(ctx: PlaybackContext, ev: PlaybackEvent): ReduceResult {
  switch (ev.type) {
    case "CLOSE_PEN": {
      const dest = ctx.returnTo ?? "LISTENING_QA";
      if (ev.hasStrokes) {
        // T17
        return out({ ...ctx, state: dest, snapshot: "capturing" }, [{ type: "CAPTURE_SNAPSHOT" }, { type: "ENABLE_MIC" }]);
      }
      // T18
      return out({ ...ctx, state: dest, snapshot: "none" }, [{ type: "CLEAR_STROKES" }, { type: "ENABLE_MIC" }]);
    }
    case "SNAPSHOT_RESULT": // T19
      if (ctx.snapshot !== "capturing") return same(ctx);
      return out({ ...ctx, snapshot: ev.ok ? "ready" : "failed" }, []);
    default:
      return same(ctx);
  }
}

/** Q&A is over: either wait for the student's reply (T25) or return to the lesson (T26). */
function finishQa(ctx: PlaybackContext, prefix: PlaybackEffect[]): ReduceResult {
  const meta = ctx.qaMeta;
  const done: PlaybackContext = { ...ctx, qaRequestId: null, qaPlaying: false, snapshot: "none", hintLevel: meta?.hint_level ?? ctx.hintLevel };
  if (meta?.expects_reply) {
    return out(
      { ...done, state: "WAITING_SOCRATIC_INPUT", qaContext: "socratic_reply", returnTo: "WAITING_SOCRATIC_INPUT" },
      [...prefix, { type: "ENABLE_MIC" }, { type: "CLEAR_STROKES" }],
    );
  }
  return out({ ...done, state: "RESUMING" }, [
    ...prefix,
    { type: "CLOSE_SUB_VIEW" },
    { type: "CLOSE_QA_PANEL" },
    { type: "CLEAR_STROKES" },
    { type: "PLAY_BRIDGE", key: "resume", epoch: ctx.epoch },
  ]);
}

/** T28 / R-11: follow-up raised during an answer. Resume pointer is untouched. */
function interruptToListening(ctx: PlaybackContext, prefix: PlaybackEffect[]): ReduceResult {
  return out(
    {
      ...ctx,
      state: "LISTENING_QA",
      epoch: ctx.epoch + 1,
      followUpRequested: false,
      qaRequestId: null,
      qaStepsBuffered: ctx.qaStepsPlayed,
      qaPlaying: false,
      qaDone: false,
      qaMeta: null,
      qaContext: "raise_hand",
      returnTo: "LISTENING_QA",
    },
    [...prefix, { type: "ABORT_QA_STREAM" }, { type: "ENABLE_MIC" }],
  );
}

function answering(ctx: PlaybackContext, ev: PlaybackEvent): ReduceResult {
  switch (ev.type) {
    case "QA_STEP_BUFFERED": {
      // T22
      const c: PlaybackContext = { ...ctx, qaStepsBuffered: ctx.qaStepsBuffered + 1 };
      if (!c.qaPlaying && !c.followUpRequested && c.qaStepsPlayed < c.qaStepsBuffered) {
        return out({ ...c, qaPlaying: true }, [{ type: "PLAY_QA_STEP", n: c.qaStepsPlayed, epoch: c.epoch }]);
      }
      return out(c, []);
    }

    case "QA_STEP_ENDED": {
      if (!ctx.qaPlaying) return same(ctx);
      const n = ctx.qaStepsPlayed;
      const c: PlaybackContext = { ...ctx, qaPlaying: false, qaStepsPlayed: n + 1 };
      const flush: PlaybackEffect = { type: "FLUSH_STEP", pointer: ctx.pointer, qaStep: n };
      if (c.followUpRequested) return interruptToListening(c, [flush]); // T28
      if (c.qaStepsPlayed < c.qaStepsBuffered) {
        // T23
        return out({ ...c, qaPlaying: true }, [flush, { type: "PLAY_QA_STEP", n: n + 1, epoch: c.epoch }]);
      }
      if (c.qaDone && c.qaMeta) return finishQa(c, [flush]); // T25 / T26
      return out(c, [flush]);
    }

    case "QA_DONE": {
      // T24 (+ defensive: nothing left to play -> finish now)
      const c: PlaybackContext = { ...ctx, qaDone: true, qaMeta: ev.meta, hintLevel: ev.meta.hint_level };
      if (!c.qaPlaying && !c.followUpRequested && c.qaStepsPlayed >= c.qaStepsBuffered) return finishQa(c, []);
      return out(c, []);
    }

    case "RAISE_HAND": // T27 (or immediate interrupt when nothing is being spoken)
      if (ctx.qaPlaying) return out({ ...ctx, followUpRequested: true }, []);
      return interruptToListening(ctx, []);

    case "QA_FAILED": {
      // T29 / R-19: resumePointer preserved.
      const dest = ctx.returnTo ?? "LISTENING_QA";
      return out(
        {
          ...ctx,
          state: dest,
          epoch: ctx.epoch + 1,
          qaContext: dest === "WAITING_SOCRATIC_INPUT" ? "socratic_reply" : "raise_hand",
          qaRequestId: null,
          qaPlaying: false,
          qaDone: false,
          qaStepsBuffered: ctx.qaStepsPlayed,
          followUpRequested: false,
        },
        [{ type: "ABORT_QA_STREAM" }, { type: "CLOSE_SUB_VIEW" }, { type: "SHOW_QA_ERROR" }, { type: "ENABLE_MIC" }],
      );
    }

    default:
      return same(ctx);
  }
}

function resuming(ctx: PlaybackContext, ev: PlaybackEvent): ReduceResult {
  if (ev.type !== "RESUME_BRIDGE_ENDED") return same(ctx);
  const r = resolveResume(ctx);
  const cleared = clearCycle({ ...ctx, starved: false });
  if (r.kind === "step") return advance(cleared, r.pointer, [{ type: "CLOSE_SUB_VIEW" }]); // T32 (+ R-02 ripple)
  if (r.kind === "pending") return out({ ...cleared, state: "TEACHING", starved: true }, [{ type: "CLOSE_SUB_VIEW" }]); // T33
  return out({ ...cleared, state: "COMPLETED" }, [{ type: "CLOSE_SUB_VIEW" }, { type: "SHOW_COMPLETION" }]); // T34
}

function completed(ctx: PlaybackContext, ev: PlaybackEvent): ReduceResult {
  switch (ev.type) {
    case "RAISE_HAND": // T35
      return out(
        { ...ctx, state: "LISTENING_QA", resumePointer: null, resumeEnd: true, returnTo: "LISTENING_QA", qaContext: "raise_hand" },
        [{ type: "OPEN_QA_PANEL" }, { type: "ENABLE_MIC" }],
      );
    case "SEEK": {
      // T36
      if (!isBuffered(ctx, ev.pointer)) return same(ctx);
      const epoch = ctx.epoch + 1;
      return out({ ...ctx, state: "TEACHING", epoch, pointer: ev.pointer, starved: false, resumePointer: null, resumeEnd: false }, [
        { type: "CANCEL_AUDIO_AND_TIMERS" },
        { type: "PERSIST_PROGRESS", pointer: ev.pointer },
        { type: "PLAY_STEP", pointer: ev.pointer, epoch },
      ]);
    }
    default:
      return same(ctx);
  }
}

/* ───────────── entry point ───────────── */

export function reducePlayback(ctx: PlaybackContext, ev: PlaybackEvent): ReduceResult {
  // I-6: any event carrying a stale epoch is ignored.
  if ("epoch" in ev && ev.epoch !== ctx.epoch) return same(ctx);

  // T37: buffer updates are valid in every state.
  if (ev.type === "STEP_BUFFERED") return afterBufferChange(withStepBuffered(ctx, ev));
  if (ev.type === "STREAM_DONE") return afterBufferChange(withStreamDone(ctx, ev));

  // Instant user-triggered Pause / Resume during spoken playback (TEACHING, HAND_RAISED_FINISHING_STEP, ANSWERING_QA, RESUMING).
  if (ev.type === "PAUSE") {
    const canPause =
      !ctx.paused &&
      (ctx.state === "TEACHING" ||
        ctx.state === "HAND_RAISED_FINISHING_STEP" ||
        ctx.state === "ANSWERING_QA" ||
        ctx.state === "RESUMING");
    if (!canPause) return same(ctx);
    return out({ ...ctx, paused: true }, [{ type: "PAUSE_AUDIO" }]);
  }
  if (ev.type === "UNPAUSE") {
    if (!ctx.paused) return same(ctx);
    return out({ ...ctx, paused: false }, [{ type: "RESUME_AUDIO" }]);
  }

  switch (ctx.state) {
    case "IDLE":
      return idle(ctx, ev);
    case "TEACHING":
      return teaching(ctx, ev);
    case "HAND_RAISED_FINISHING_STEP":
      return handRaised(ctx, ev);
    case "CIRCLING_ANNOTATE":
      return circling(ctx, ev);
    case "LISTENING_QA":
    case "WAITING_SOCRATIC_INPUT":
      return inputState(ctx, ev);
    case "ANSWERING_QA":
      return answering(ctx, ev);
    case "RESUMING":
      return resuming(ctx, ev);
    case "COMPLETED":
      return completed(ctx, ev);
  }
}
