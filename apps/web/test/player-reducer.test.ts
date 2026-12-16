// ---- Path: apps/web/test/player-reducer.test.ts ----
import type { PlaybackEvent } from "@tutor/shared";
import { describe, expect, it } from "vitest";
import { createPlayerState, playerReducer, type PlayerState } from "../src/lib/playback/player-reducer";

const run = (s: PlayerState, ...events: PlaybackEvent[]): PlayerState =>
  events.reduce((st, event) => playerReducer(st, { kind: "event", event }), s);

const buffered = (n: number): PlaybackEvent[] =>
  Array.from({ length: n }, (_, i) => ({ type: "STEP_BUFFERED", slideIndex: 0, stepIndex: i }) as const);

describe("playerReducer (effect queue)", () => {
  it("keeps every effect when several events are batched, in order", () => {
    const s = run(createPlayerState(), ...buffered(2), { type: "START" });
    expect(s.ctx.state).toBe("TEACHING");
    expect(s.queue.map((q) => q.effect.type)).toEqual(["UNLOCK_AUDIO", "RIPPLE", "PLAY_STEP"]);
    const ids = s.queue.map((q) => q.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
  });

  it("drain removes only executed effects", () => {
    const s = run(createPlayerState(), ...buffered(1), { type: "START" });
    const drained = playerReducer(s, { kind: "drain", upTo: 2 });
    expect(drained.queue.map((q) => q.effect.type)).toEqual(["PLAY_STEP"]);
    expect(playerReducer(drained, { kind: "drain", upTo: 2 })).toBe(drained);
  });

  it("I-3: Raise Hand never emits an audio cancel", () => {
    const s = run(createPlayerState(), ...buffered(2), { type: "START" }, { type: "RAISE_HAND" });
    expect(s.ctx.state).toBe("HAND_RAISED_FINISHING_STEP");
    expect(s.queue.some((q) => q.effect.type === "CANCEL_AUDIO_AND_TIMERS")).toBe(false);
    expect(s.queue.some((q) => q.effect.type === "OPEN_QA_PANEL")).toBe(true);
  });

  it("I-6: a late STEP_AUDIO_ENDED from before a SEEK is ignored", () => {
    const s0 = run(createPlayerState(), ...buffered(2), { type: "START" });
    const s1 = run(s0, { type: "SEEK", pointer: { slide_index: 0, step_index: 1 } });
    expect(s1.ctx.epoch).toBe(1);
    const s2 = run(s1, { type: "STEP_AUDIO_ENDED", epoch: 0 });
    expect(s2).toBe(s1);
  });

  it("init sets the stored pointer only while IDLE (R-16)", () => {
    const idle = playerReducer(createPlayerState(), { kind: "init", pointer: { slide_index: 1, step_index: 2 } });
    expect(idle.ctx.pointer).toEqual({ slide_index: 1, step_index: 2 });
    const playing = run(createPlayerState(), ...buffered(1), { type: "START" });
    expect(playerReducer(playing, { kind: "init", pointer: { slide_index: 3, step_index: 0 } })).toBe(playing);
  });
});
