// ---- Path: apps/web/src/lib/playback/player-reducer.ts ----
// useReducer wrapper around the PURE shared reducer. Effects are QUEUED in state (not lost when React batches
// several dispatches into one render) and drained by id after the runner has executed them.
import { createInitialContext, reducePlayback } from "@tutor/shared";
import type { PlaybackContext, PlaybackEffect, PlaybackEvent, PlaybackPointer } from "@tutor/shared";

export type QueuedEffect = { id: number; effect: PlaybackEffect };
export type PlayerState = { ctx: PlaybackContext; queue: readonly QueuedEffect[]; nextId: number };
export type PlayerAction =
  | { kind: "event"; event: PlaybackEvent }
  | { kind: "drain"; upTo: number }
  | { kind: "init"; pointer: PlaybackPointer }; // R-16: pointer = stored progress

export function createPlayerState(pointer?: PlaybackPointer): PlayerState {
  return { ctx: createInitialContext(pointer), queue: [], nextId: 1 };
}

export function playerReducer(s: PlayerState, a: PlayerAction): PlayerState {
  switch (a.kind) {
    case "drain": {
      const queue = s.queue.filter((q) => q.id > a.upTo);
      return queue.length === s.queue.length ? s : { ...s, queue };
    }
    case "init":
      return s.ctx.state === "IDLE" ? { ...s, ctx: { ...s.ctx, pointer: { ...a.pointer } } } : s;
    case "event": {
      const r = reducePlayback(s.ctx, a.event);
      if (r.ctx === s.ctx && r.effects.length === 0) return s;
      let id = s.nextId;
      const added = r.effects.map((effect) => ({ id: id++, effect }));
      return { ctx: r.ctx, queue: added.length > 0 ? [...s.queue, ...added] : s.queue, nextId: id };
    }
  }
}
