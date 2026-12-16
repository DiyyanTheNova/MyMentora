// ---- Path: /packages/shared/test/machine.test.ts ----
import { describe, expect, it } from "vitest";
import { PLAYBACK_STATES, createInitialContext, reducePlayback } from "../src";
import type { PlaybackContext, PlaybackEffect, PlaybackEvent, PlaybackPointer, QaAnswerMeta } from "../src";

/* ───────────── helpers ───────────── */

const P = (s: number, t: number): PlaybackPointer => ({ slide_index: s, step_index: t });

const META = (o: Partial<QaAnswerMeta> = {}): QaAnswerMeta => ({
  expects_reply: false,
  resolved: false,
  hint_level: 0,
  cited_pages: [],
  used_vision: false,
  grounded_in_source: true,
  retrieval: "none",
  ...o,
});

function run(ctx: PlaybackContext, ...events: PlaybackEvent[]) {
  let c = ctx;
  const effects: PlaybackEffect[] = [];
  for (const ev of events) {
    const r = reducePlayback(c, ev);
    c = r.ctx;
    effects.push(...r.effects);
  }
  return { ctx: c, effects };
}

const types = (effects: PlaybackEffect[]) => effects.map((e) => e.type);

/** Build a context with `layout[i]` buffered steps in slide i. */
function buffered(layout: number[], opts: { done?: boolean; wait?: string[] } = {}): PlaybackContext {
  const events: PlaybackEvent[] = [];
  layout.forEach((count, s) => {
    for (let t = 0; t < count; t++) {
      events.push({ type: "STEP_BUFFERED", slideIndex: s, stepIndex: t, waitForStudent: (opts.wait ?? []).includes(`${s}:${t}`) });
    }
  });
  if (opts.done ?? true) events.push({ type: "STREAM_DONE", stepCounts: layout });
  return run(createInitialContext(), ...events).ctx;
}

const started = (layout: number[], opts: { done?: boolean; wait?: string[] } = {}) =>
  run(buffered(layout, opts), { type: "START" }).ctx;

/** TEACHING -> RAISE_HAND -> audio ended -> LISTENING_QA */
const listening = (layout: number[], opts: { done?: boolean } = {}) =>
  run(started(layout, opts), { type: "RAISE_HAND" }, { type: "STEP_AUDIO_ENDED", epoch: 0 }).ctx;

/* ───────────── start-up (T1–T3) ───────────── */

describe("start-up", () => {
  it("T1: START with first step buffered -> TEACHING", () => {
    const r = reducePlayback(buffered([2]), { type: "START" });
    expect(r.ctx.state).toBe("TEACHING");
    expect(r.effects).toEqual([
      { type: "UNLOCK_AUDIO" },
      { type: "RIPPLE", reason: "lesson_start" },
      { type: "PLAY_STEP", pointer: P(0, 0), epoch: 0 },
    ]);
  });

  it("T2/T3: START before buffering waits, then the first step starts it", () => {
    const a = run(createInitialContext(), { type: "START" });
    expect(a.ctx.state).toBe("IDLE");
    expect(a.ctx.startRequested).toBe(true);
    expect(a.effects).toEqual([]);
    const b = run(a.ctx, { type: "STEP_BUFFERED", slideIndex: 0, stepIndex: 0 });
    expect(b.ctx.state).toBe("TEACHING");
    expect(types(b.effects)).toEqual(["UNLOCK_AUDIO", "RIPPLE", "PLAY_STEP"]);
  });

  it("restores a saved pointer after refresh (R-16)", () => {
    const ctx0 = createInitialContext(P(0, 1));
    const ctx1 = run(ctx0, { type: "STEP_BUFFERED", slideIndex: 0, stepIndex: 0 }, { type: "STEP_BUFFERED", slideIndex: 0, stepIndex: 1 }).ctx;
    const r = reducePlayback(ctx1, { type: "START" });
    expect(r.effects).toContainEqual({ type: "PLAY_STEP", pointer: P(0, 1), epoch: 0 });
  });

  it("ignores unrelated events in IDLE", () => {
    const ctx = createInitialContext();
    for (const ev of [{ type: "RAISE_HAND" }, { type: "SUBMIT_QA", requestId: "r" }, { type: "CANCEL_QA" }] as PlaybackEvent[]) {
      const r = reducePlayback(ctx, ev);
      expect(r.ctx).toBe(ctx);
      expect(r.effects).toEqual([]);
    }
  });
});

/* ───────────── teaching flow (T4–T7) ───────────── */

describe("teaching flow", () => {
  it("T5: advances within a slide, and ripples on a slide change", () => {
    const a = run(started([2, 1]), { type: "STEP_AUDIO_ENDED", epoch: 0 });
    expect(a.ctx.pointer).toEqual(P(0, 1));
    expect(a.effects).toEqual([
      { type: "FLUSH_STEP", pointer: P(0, 0) },
      { type: "PERSIST_PROGRESS", pointer: P(0, 1) },
      { type: "PLAY_STEP", pointer: P(0, 1), epoch: 0 },
    ]);
    const b = run(a.ctx, { type: "STEP_AUDIO_ENDED", epoch: 0 });
    expect(b.ctx.pointer).toEqual(P(1, 0));
    expect(b.effects).toContainEqual({ type: "RIPPLE", reason: "slide_transition" });
  });

  it("T4: a wait_for_student step opens socratic input", () => {
    const a = run(started([2], { wait: ["0:0"] }), { type: "STEP_AUDIO_ENDED", epoch: 0 });
    expect(a.ctx.state).toBe("WAITING_SOCRATIC_INPUT");
    expect(a.ctx.qaContext).toBe("socratic_reply");
    expect(a.ctx.returnTo).toBe("WAITING_SOCRATIC_INPUT");
    expect(types(a.effects)).toEqual(["FLUSH_STEP", "ENABLE_MIC", "PERSIST_PROGRESS"]);

    const b = run(a.ctx, { type: "CONTINUE_LESSON" }, { type: "RESUME_BRIDGE_ENDED", epoch: 0 });
    expect(b.ctx.state).toBe("TEACHING");
    expect(b.ctx.pointer).toEqual(P(0, 1));
  });

  it("T6 + T37: starves when the next step is not buffered, then wakes when it arrives", () => {
    const a = run(started([1], { done: false }), { type: "STEP_AUDIO_ENDED", epoch: 0 });
    expect(a.ctx.state).toBe("TEACHING");
    expect(a.ctx.starved).toBe(true);
    expect(types(a.effects)).toEqual(["FLUSH_STEP"]);
    const b = run(a.ctx, { type: "STEP_BUFFERED", slideIndex: 0, stepIndex: 1 });
    expect(b.ctx.starved).toBe(false);
    expect(b.effects).toContainEqual({ type: "PLAY_STEP", pointer: P(0, 1), epoch: 0 });
  });

  it("T7: last step with a finished stream -> COMPLETED", () => {
    const a = run(started([1]), { type: "STEP_AUDIO_ENDED", epoch: 0 });
    expect(a.ctx.state).toBe("COMPLETED");
    expect(types(a.effects)).toEqual(["FLUSH_STEP", "SHOW_COMPLETION"]);
  });

  it("a starved lesson completes when STREAM_DONE arrives", () => {
    const a = run(started([1], { done: false }), { type: "STEP_AUDIO_ENDED", epoch: 0 }, { type: "STREAM_DONE", stepCounts: [1] });
    expect(a.ctx.state).toBe("COMPLETED");
    expect(types(a.effects)).toContain("SHOW_COMPLETION");
  });
});

/* ───────────── Raise Hand (T8–T15, R-01, R-02, R-03, I-3, I-5) ───────────── */

describe("Raise Hand finishes the current step before pausing", () => {
  it("T8: raising the hand does NOT cancel audio, pause, or start anything", () => {
    const r = reducePlayback(started([3]), { type: "RAISE_HAND" });
    expect(r.ctx.state).toBe("HAND_RAISED_FINISHING_STEP");
    expect(r.effects).toEqual([{ type: "PERSIST_PROGRESS", pointer: P(0, 0) }, { type: "OPEN_QA_PANEL" }]);
    expect(types(r.effects)).not.toContain("CANCEL_AUDIO_AND_TIMERS");
    expect(types(r.effects)).not.toContain("PLAY_STEP");
    expect(types(r.effects)).not.toContain("ENABLE_MIC");
    expect(r.ctx.resumePointer).toEqual(P(0, 1));
  });

  it("the mic and the acknowledgement only happen AFTER the step's audio ends (T15)", () => {
    const raised = run(started([3]), { type: "RAISE_HAND" });
    const stale = reducePlayback(raised.ctx, { type: "STEP_AUDIO_ENDED", epoch: 99 });
    expect(stale.ctx).toBe(raised.ctx);

    const ended = reducePlayback(raised.ctx, { type: "STEP_AUDIO_ENDED", epoch: 0 });
    expect(ended.ctx.state).toBe("LISTENING_QA");
    expect(ended.ctx.qaContext).toBe("raise_hand");
    expect(types(ended.effects)).toEqual(["FLUSH_STEP", "ENABLE_MIC", "PLAY_BRIDGE"]);
    expect(ended.effects).toContainEqual({ type: "PLAY_BRIDGE", key: "hand_ack", epoch: 0 });
  });

  it("R-01 / T10: double raise is idempotent and never rewrites the resume pointer (I-5)", () => {
    const a = run(started([3], { done: false }), { type: "RAISE_HAND" });
    const b = run(a.ctx, { type: "RAISE_HAND" }, { type: "STEP_BUFFERED", slideIndex: 0, stepIndex: 3 }, { type: "RAISE_HAND" });
    expect(b.ctx.state).toBe("HAND_RAISED_FINISHING_STEP");
    expect(b.ctx.resumePointer).toEqual(P(0, 1));
    expect(b.effects).toEqual([]);
  });

  it("T11/T14: pen chosen early is honored once the step ends", () => {
    const a = run(started([3]), { type: "RAISE_HAND" }, { type: "OPEN_PEN" });
    expect(a.ctx.state).toBe("HAND_RAISED_FINISHING_STEP");
    expect(a.ctx.penRequested).toBe(true);
    const b = run(a.ctx, { type: "STEP_AUDIO_ENDED", epoch: 0 });
    expect(b.ctx.state).toBe("CIRCLING_ANNOTATE");
    expect(b.ctx.returnTo).toBe("LISTENING_QA");
    expect(types(b.effects)).toEqual(["FLUSH_STEP", "SHOW_PEN"]);
  });

  it("T12/T13: lowering the hand early resumes after the step ends", () => {
    const pre = run(started([3]), { type: "RAISE_HAND" }, { type: "CANCEL_QA" });
    const a = run(pre.ctx, { type: "STEP_AUDIO_ENDED", epoch: 0 });
    expect(a.ctx.state).toBe("RESUMING");
    expect(types(a.effects)).toEqual(["FLUSH_STEP", "CLOSE_QA_PANEL", "PLAY_BRIDGE"]);
    const b = run(a.ctx, { type: "RESUME_BRIDGE_ENDED", epoch: 0 });
    expect(b.ctx.state).toBe("TEACHING");
    expect(b.ctx.pointer).toEqual(P(0, 1));
    expect(b.effects).toContainEqual({ type: "PLAY_STEP", pointer: P(0, 1), epoch: 0 });
  });

  it("R-02: raising on the last step of a slide resumes in the next slide, with the ripple on resume only", () => {
    const raised = run(started([1, 2]), { type: "RAISE_HAND" });
    expect(raised.ctx.resumePointer).toEqual(P(1, 0));
    expect(types(raised.effects)).not.toContain("RIPPLE");
    const resumed = run(raised.ctx, { type: "STEP_AUDIO_ENDED", epoch: 0 }, { type: "CANCEL_QA" }, { type: "RESUME_BRIDGE_ENDED", epoch: 0 });
    expect(resumed.ctx.pointer).toEqual(P(1, 0));
    expect(resumed.effects).toContainEqual({ type: "RIPPLE", reason: "slide_transition" });
  });

  it("R-03: raising on the very last step resumes to COMPLETED", () => {
    const raised = run(started([1]), { type: "RAISE_HAND" });
    expect(raised.ctx.resumePointer).toBeNull();
    expect(raised.ctx.resumeEnd).toBe(true);
    const done = run(raised.ctx, { type: "STEP_AUDIO_ENDED", epoch: 0 }, { type: "CANCEL_QA" }, { type: "RESUME_BRIDGE_ENDED", epoch: 0 });
    expect(done.ctx.state).toBe("COMPLETED");
    expect(types(done.effects)).toContain("SHOW_COMPLETION");
  });

  it("T33: if the resume step is not buffered yet, TEACHING starves until it arrives", () => {
    const a = run(
      started([1], { done: false }),
      { type: "RAISE_HAND" },
      { type: "STEP_AUDIO_ENDED", epoch: 0 },
      { type: "CANCEL_QA" },
      { type: "RESUME_BRIDGE_ENDED", epoch: 0 },
    );
    expect(a.ctx.state).toBe("TEACHING");
    expect(a.ctx.starved).toBe(true);
    const b = run(a.ctx, { type: "STEP_BUFFERED", slideIndex: 0, stepIndex: 1 });
    expect(b.effects).toContainEqual({ type: "PLAY_STEP", pointer: P(0, 1), epoch: 0 });
  });

  it("defensive: raising while starved (nothing speaking) goes straight to listening", () => {
    const starved = run(started([1], { done: false }), { type: "STEP_AUDIO_ENDED", epoch: 0 }).ctx;
    const r = reducePlayback(starved, { type: "RAISE_HAND" });
    expect(r.ctx.state).toBe("LISTENING_QA");
    expect(r.ctx.starved).toBe(false);
    expect(types(r.effects)).toContain("ENABLE_MIC");
  });
});

/* ───────────── pen & snapshot (T16–T19) ───────────── */

describe("pen and snapshot", () => {
  it("T16-T20: circle flow blocks submit while capturing, then allows it", () => {
    const a = run(listening([3]), { type: "OPEN_PEN" });
    expect(a.ctx.state).toBe("CIRCLING_ANNOTATE");
    expect(types(a.effects)).toEqual(["DISABLE_MIC", "SHOW_PEN"]);

    const b = run(a.ctx, { type: "CLOSE_PEN", hasStrokes: true });
    expect(b.ctx.state).toBe("LISTENING_QA");
    expect(b.ctx.snapshot).toBe("capturing");
    expect(types(b.effects)).toEqual(["CAPTURE_SNAPSHOT", "ENABLE_MIC"]);

    const blocked = reducePlayback(b.ctx, { type: "SUBMIT_QA", requestId: "r1" });
    expect(blocked.ctx).toBe(b.ctx);

    const c = run(b.ctx, { type: "SNAPSHOT_RESULT", ok: true });
    expect(c.ctx.snapshot).toBe("ready");
    const d = reducePlayback(c.ctx, { type: "SUBMIT_QA", requestId: "r1" });
    expect(d.ctx.state).toBe("ANSWERING_QA");
  });

  it("T18: closing the pen without strokes clears them", () => {
    const a = run(listening([3]), { type: "OPEN_PEN" }, { type: "CLOSE_PEN", hasStrokes: false });
    expect(a.ctx.snapshot).toBe("none");
    expect(types(a.effects)).toEqual(["DISABLE_MIC", "SHOW_PEN", "CLEAR_STROKES", "ENABLE_MIC"]);
  });

  it("T19: a snapshot result with nothing in flight is ignored; a failed capture is recorded", () => {
    const idleListen = listening([3]);
    expect(reducePlayback(idleListen, { type: "SNAPSHOT_RESULT", ok: true }).ctx).toBe(idleListen);
    const failed = run(idleListen, { type: "OPEN_PEN" }, { type: "CLOSE_PEN", hasStrokes: true }, { type: "SNAPSHOT_RESULT", ok: false });
    expect(failed.ctx.snapshot).toBe("failed");
  });
});

/* ───────────── Q&A (T20–T29, R-06, R-10, R-11, R-19) ───────────── */

describe("Q&A", () => {
  it("full raise-hand scenario: T8 -> T15 -> T20 -> T22 -> T24 -> T26 -> T32", () => {
    const a = run(listening([3]), { type: "SUBMIT_QA", requestId: "r1" });
    expect(a.ctx.state).toBe("ANSWERING_QA");
    expect(a.effects).toEqual([
      { type: "DISABLE_MIC" },
      { type: "SEND_QA", requestId: "r1", reveal: false },
      { type: "OPEN_SUB_VIEW" },
    ]);

    const b = run(a.ctx, { type: "QA_STEP_BUFFERED" });
    expect(b.effects).toEqual([{ type: "PLAY_QA_STEP", n: 0, epoch: 0 }]);
    expect(b.ctx.qaPlaying).toBe(true);

    const c = run(b.ctx, { type: "QA_DONE", meta: META() });
    expect(c.ctx.state).toBe("ANSWERING_QA");
    expect(c.ctx.qaDone).toBe(true);

    const d = run(c.ctx, { type: "QA_STEP_ENDED", epoch: 0 });
    expect(d.ctx.state).toBe("RESUMING");
    expect(d.effects).toEqual([
      { type: "FLUSH_STEP", pointer: P(0, 0), qaStep: 0 },
      { type: "CLOSE_SUB_VIEW" },
      { type: "CLOSE_QA_PANEL" },
      { type: "CLEAR_STROKES" },
      { type: "PLAY_BRIDGE", key: "resume", epoch: 0 },
    ]);

    const e = run(d.ctx, { type: "RESUME_BRIDGE_ENDED", epoch: 0 });
    expect(e.ctx.state).toBe("TEACHING");
    expect(e.ctx.pointer).toEqual(P(0, 1));
    expect(e.ctx.resumePointer).toBeNull();
    expect(e.effects).toEqual([
      { type: "CLOSE_SUB_VIEW" },
      { type: "PERSIST_PROGRESS", pointer: P(0, 1) },
      { type: "PLAY_STEP", pointer: P(0, 1), epoch: 0 },
    ]);
  });

  it("T23: plays buffered Q&A steps one at a time", () => {
    const a = run(listening([3]), { type: "SUBMIT_QA", requestId: "r1" }, { type: "QA_STEP_BUFFERED" }, { type: "QA_STEP_BUFFERED" });
    expect(a.effects.filter((e) => e.type === "PLAY_QA_STEP")).toHaveLength(1);
    const b = run(a.ctx, { type: "QA_STEP_ENDED", epoch: 0 });
    expect(b.effects).toContainEqual({ type: "PLAY_QA_STEP", n: 1, epoch: 0 });
  });

  it("T24 defensive: QA_DONE after every step already played finishes immediately", () => {
    const a = run(
      listening([3]),
      { type: "SUBMIT_QA", requestId: "r1" },
      { type: "QA_STEP_BUFFERED" },
      { type: "QA_STEP_ENDED", epoch: 0 },
    );
    expect(a.ctx.state).toBe("ANSWERING_QA");
    const b = run(a.ctx, { type: "QA_DONE", meta: META() });
    expect(b.ctx.state).toBe("RESUMING");
  });

  it("T25: socratic reply expected -> WAITING_SOCRATIC_INPUT with hint level mirrored", () => {
    const a = run(
      listening([3]),
      { type: "SUBMIT_QA", requestId: "r1" },
      { type: "QA_STEP_BUFFERED" },
      { type: "QA_DONE", meta: META({ expects_reply: true, hint_level: 1 }) },
      { type: "QA_STEP_ENDED", epoch: 0 },
    );
    expect(a.ctx.state).toBe("WAITING_SOCRATIC_INPUT");
    expect(a.ctx.qaContext).toBe("socratic_reply");
    expect(a.ctx.hintLevel).toBe(1);
    expect(a.ctx.qaRequestId).toBeNull();
    expect(types(a.effects)).toEqual(expect.arrayContaining(["ENABLE_MIC", "CLEAR_STROKES"]));
  });

  it("socratic submit carries the confirmed reveal flag only from WAITING_SOCRATIC_INPUT", () => {
    const waiting = run(started([2], { wait: ["0:0"] }), { type: "STEP_AUDIO_ENDED", epoch: 0 }).ctx;
    const r = reducePlayback(waiting, { type: "SUBMIT_QA", requestId: "r2", reveal: true });
    expect(r.effects).toContainEqual({ type: "SEND_QA", requestId: "r2", reveal: true });
    const raiseHand = reducePlayback(listening([3]), { type: "SUBMIT_QA", requestId: "r3", reveal: true });
    expect(raiseHand.effects).toContainEqual({ type: "SEND_QA", requestId: "r3", reveal: false });
  });

  it("R-10: a second SUBMIT_QA while answering is ignored", () => {
    const a = run(listening([3]), { type: "SUBMIT_QA", requestId: "r1" });
    const b = reducePlayback(a.ctx, { type: "SUBMIT_QA", requestId: "r2" });
    expect(b.ctx).toBe(a.ctx);
  });

  it("R-06: steps arriving during Q&A are only buffered", () => {
    const a = run(listening([2], { done: false }), { type: "SUBMIT_QA", requestId: "r1" });
    const b = run(a.ctx, { type: "STEP_BUFFERED", slideIndex: 0, stepIndex: 2 });
    expect(b.effects).toEqual([]);
    expect(b.ctx.bufferedSteps).toEqual([3]);
  });

  it("T27/T28 (R-11): a follow-up raise finishes the CURRENT Q&A step, aborts the rest, keeps the resume pointer", () => {
    const a = run(listening([3]), { type: "SUBMIT_QA", requestId: "r1" }, { type: "QA_STEP_BUFFERED" }, { type: "RAISE_HAND" });
    expect(a.ctx.state).toBe("ANSWERING_QA");
    expect(a.ctx.followUpRequested).toBe(true);
    expect(types(a.effects)).not.toContain("ABORT_QA_STREAM");

    const b = run(a.ctx, { type: "QA_STEP_ENDED", epoch: 0 });
    expect(b.ctx.state).toBe("LISTENING_QA");
    expect(b.ctx.resumePointer).toEqual(P(0, 1));
    expect(b.ctx.epoch).toBe(1);
    expect(types(b.effects)).toEqual(["FLUSH_STEP", "ABORT_QA_STREAM", "ENABLE_MIC"]);
  });

  it("raising while no Q&A step is speaking interrupts immediately", () => {
    const pre = run(listening([3]), { type: "SUBMIT_QA", requestId: "r1" });
    const a = run(pre.ctx, { type: "RAISE_HAND" });
    expect(a.ctx.state).toBe("LISTENING_QA");
    expect(types(a.effects)).toEqual(["ABORT_QA_STREAM", "ENABLE_MIC"]);
  });

  it("T29 / R-19: Q&A failure returns to listening with the resume pointer intact", () => {
    const a = run(listening([3]), { type: "SUBMIT_QA", requestId: "r1" }, { type: "QA_FAILED" });
    expect(a.ctx.state).toBe("LISTENING_QA");
    expect(a.ctx.resumePointer).toEqual(P(0, 1));
    expect(a.ctx.qaRequestId).toBeNull();
    expect(types(a.effects)).toEqual(expect.arrayContaining(["CLOSE_SUB_VIEW", "SHOW_QA_ERROR", "ENABLE_MIC"]));
    const resumed = run(a.ctx, { type: "CANCEL_QA" }, { type: "RESUME_BRIDGE_ENDED", epoch: a.ctx.epoch });
    expect(resumed.ctx.state).toBe("TEACHING");
    expect(resumed.ctx.pointer).toEqual(P(0, 1));
  });

  it("T29: a failure during a socratic answer returns to WAITING_SOCRATIC_INPUT", () => {
    const waiting = run(started([2], { wait: ["0:0"] }), { type: "STEP_AUDIO_ENDED", epoch: 0 }).ctx;
    const a = run(waiting, { type: "SUBMIT_QA", requestId: "r1" }, { type: "QA_FAILED" });
    expect(a.ctx.state).toBe("WAITING_SOCRATIC_INPUT");
    expect(a.ctx.qaContext).toBe("socratic_reply");
  });

  it("T21: cancelling from LISTENING_QA resumes the lesson", () => {
    const a = run(listening([3]), { type: "CANCEL_QA" });
    expect(a.ctx.state).toBe("RESUMING");
    expect(types(a.effects)).toEqual(["CLEAR_STROKES", "CLOSE_QA_PANEL", "DISABLE_MIC", "PLAY_BRIDGE"]);
  });

  it("T31: QUIZ_DONE from a wait resumes the lesson", () => {
    const a = run(started([2], { wait: ["0:0"] }), { type: "STEP_AUDIO_ENDED", epoch: 0 }, { type: "QUIZ_DONE" });
    expect(a.ctx.state).toBe("RESUMING");
    expect(a.ctx.resumePointer).toEqual(P(0, 1));
  });
});

/* ───────────── COMPLETED, SEEK, epochs ───────────── */

describe("COMPLETED, SEEK and epoch fencing", () => {
  it("T35: raising the hand after completion opens Q&A, then returns to COMPLETED", () => {
    const done = run(started([1]), { type: "STEP_AUDIO_ENDED", epoch: 0 }).ctx;
    expect(done.state).toBe("COMPLETED");
    const a = run(done, { type: "RAISE_HAND" });
    expect(a.ctx.state).toBe("LISTENING_QA");
    expect(a.ctx.resumeEnd).toBe(true);
    expect(types(a.effects)).toEqual(["OPEN_QA_PANEL", "ENABLE_MIC"]);
    const b = run(a.ctx, { type: "CANCEL_QA" }, { type: "RESUME_BRIDGE_ENDED", epoch: 0 });
    expect(b.ctx.state).toBe("COMPLETED");
  });

  it("T36: SEEK from COMPLETED replays from the pointer", () => {
    const done = run(started([2]), { type: "STEP_AUDIO_ENDED", epoch: 0 }, { type: "STEP_AUDIO_ENDED", epoch: 0 }).ctx;
    expect(done.state).toBe("COMPLETED");
    const a = run(done, { type: "SEEK", pointer: P(0, 0) });
    expect(a.ctx.state).toBe("TEACHING");
    expect(a.ctx.epoch).toBe(1);
    expect(a.effects).toContainEqual({ type: "PLAY_STEP", pointer: P(0, 0), epoch: 1 });
  });

  it("T9 / I-6: SEEK bumps the epoch, cancels audio, and fences late events from the old audio", () => {
    const a = run(started([3]), { type: "SEEK", pointer: P(0, 2) });
    expect(a.ctx.epoch).toBe(1);
    expect(a.effects).toEqual([
      { type: "CANCEL_AUDIO_AND_TIMERS" },
      { type: "PERSIST_PROGRESS", pointer: P(0, 2) },
      { type: "PLAY_STEP", pointer: P(0, 2), epoch: 1 },
    ]);
    const stale = reducePlayback(a.ctx, { type: "STEP_AUDIO_ENDED", epoch: 0 });
    expect(stale.ctx).toBe(a.ctx);
    expect(stale.effects).toEqual([]);
  });

  it("R-09: SEEK is ignored in every Q&A state and when the target is not buffered", () => {
    expect(reducePlayback(listening([3]), { type: "SEEK", pointer: P(0, 2) }).effects).toEqual([]);
    const raised = run(started([3]), { type: "RAISE_HAND" }).ctx;
    expect(reducePlayback(raised, { type: "SEEK", pointer: P(0, 2) }).ctx).toBe(raised);
    const t = started([2]);
    expect(reducePlayback(t, { type: "SEEK", pointer: P(0, 5) }).ctx).toBe(t);
  });
});

/* ───────────── property test: random event storms ───────────── */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomEvent(rnd: () => number, ctx: PlaybackContext): PlaybackEvent {
  const pick = (n: number) => Math.floor(rnd() * n);
  const epoch = rnd() < 0.75 ? ctx.epoch : ctx.epoch + pick(3) - 1;
  switch (pick(20)) {
    case 0:
    case 1:
      return { type: "START" };
    case 2:
    case 3:
      return { type: "STEP_BUFFERED", slideIndex: pick(3), stepIndex: pick(3), waitForStudent: rnd() < 0.2 };
    case 4:
      return { type: "STREAM_DONE", stepCounts: [1 + pick(3), 1 + pick(3), 1 + pick(3)] };
    case 5:
    case 6:
      return { type: "STEP_AUDIO_ENDED", epoch };
    case 7:
    case 8:
      return { type: "RAISE_HAND" };
    case 9:
      return { type: "OPEN_PEN" };
    case 10:
      return { type: "CLOSE_PEN", hasStrokes: rnd() < 0.5 };
    case 11:
      return { type: "SNAPSHOT_RESULT", ok: rnd() < 0.5 };
    case 12:
      return { type: "SUBMIT_QA", requestId: `r${pick(1000)}`, reveal: rnd() < 0.2 };
    case 13:
      return { type: "QA_STEP_BUFFERED" };
    case 14:
      return { type: "QA_STEP_ENDED", epoch };
    case 15:
      return { type: "QA_DONE", meta: META({ expects_reply: rnd() < 0.5, hint_level: pick(4) }) };
    case 16:
      return rnd() < 0.5 ? { type: "QA_FAILED" } : { type: "CANCEL_QA" };
    case 17:
      return rnd() < 0.5 ? { type: "CONTINUE_LESSON" } : { type: "QUIZ_DONE" };
    case 18:
      return { type: "RESUME_BRIDGE_ENDED", epoch };
    default:
      return { type: "SEEK", pointer: P(pick(3), pick(3)) };
  }
}

describe("property: random event sequences never break an invariant", () => {
  it("pauses and resumes active playback via PAUSE / UNPAUSE without resetting step progress", () => {
    const t0 = started([2]);
    const p1 = reducePlayback(t0, { type: "PAUSE" });
    expect(p1.ctx.paused).toBe(true);
    expect(p1.effects).toEqual([{ type: "PAUSE_AUDIO" }]);

    const u1 = reducePlayback(p1.ctx, { type: "UNPAUSE" });
    expect(u1.ctx.paused).toBe(false);
    expect(u1.effects).toEqual([{ type: "RESUME_AUDIO" }]);

    // Also supports PAUSE/UNPAUSE while ANSWERING_QA
    const qaCtx = run(
      listening([2]),
      { type: "SUBMIT_QA", requestId: "r-pause" },
      { type: "QA_STEP_BUFFERED" },
    ).ctx;
    const p2 = reducePlayback(qaCtx, { type: "PAUSE" });
    expect(p2.ctx.paused).toBe(true);
    expect(p2.effects).toEqual([{ type: "PAUSE_AUDIO" }]);
  });

  it("300 sequences x 80 events", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rnd = mulberry32(seed);
      let ctx = createInitialContext();
      for (let i = 0; i < 80; i++) {
        const ev = randomEvent(rnd, ctx);
        const prev = ctx;
        const r = reducePlayback(ctx, ev);
        ctx = r.ctx;
        const where = `seed ${seed}, step ${i}, ${ev.type}`;

        // known state
        expect(PLAYBACK_STATES, where).toContain(ctx.state);

        // I-6: stale epoch -> nothing changes
        if ("epoch" in ev && ev.epoch !== prev.epoch) {
          expect(r.ctx, where).toBe(prev);
          expect(r.effects, where).toEqual([]);
        }

        // I-3: only SEEK may cancel audio; Raise Hand never does
        if (r.effects.some((e) => e.type === "CANCEL_AUDIO_AND_TIMERS")) expect(ev.type, where).toBe("SEEK");

        // I-2: mic only enabled in input states
        if (r.effects.some((e) => e.type === "ENABLE_MIC")) {
          expect(["LISTENING_QA", "WAITING_SOCRATIC_INPUT"], where).toContain(ctx.state);
        }

        // epoch never goes backwards
        expect(ctx.epoch, where).toBeGreaterThanOrEqual(prev.epoch);

        // structural invariants
        if (ctx.qaPlaying) expect(ctx.state, where).toBe("ANSWERING_QA");
        if (ctx.starved) expect(ctx.state, where).toBe("TEACHING");
        expect(ctx.qaStepsPlayed, where).toBeLessThanOrEqual(ctx.qaStepsBuffered);
        if (["IDLE", "TEACHING", "COMPLETED"].includes(ctx.state)) expect(ctx.resumePointer, where).toBeNull();

        // a PLAY_STEP never targets an unbuffered step
        for (const e of r.effects) {
          if (e.type === "PLAY_STEP") expect(ctx.bufferedSteps[e.pointer.slide_index] ?? 0, where).toBeGreaterThan(e.pointer.step_index);
        }
      }
    }
  });
});
