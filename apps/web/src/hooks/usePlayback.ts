// ---- Path: apps/web/src/hooks/usePlayback.ts ----
"use client";
import type { PlaybackContext, PlaybackEffect, PlaybackEvent, PlaybackPointer } from "@tutor/shared";
import { useCallback, useEffect, useReducer, useRef } from "react";
import { createPlayerState, playerReducer } from "../lib/playback/player-reducer";

export type EffectRunner = (effect: PlaybackEffect, dispatch: (e: PlaybackEvent) => void, ctx: PlaybackContext) => void;

/** React Context + useReducer wired to the pure reducer. Effects run once, in order, after commit. */
export function usePlayback(run: EffectRunner) {
  const [state, raw] = useReducer(playerReducer, undefined, () => createPlayerState());
  const ran = useRef(0);
  const runRef = useRef(run);

  useEffect(() => {
    runRef.current = run;
  });

  const dispatch = useCallback((event: PlaybackEvent) => raw({ kind: "event", event }), []);
  const initPointer = useCallback((pointer: PlaybackPointer) => raw({ kind: "init", pointer }), []);

  useEffect(() => {
    if (state.queue.length === 0) return;
    let last = ran.current;
    for (const q of state.queue) {
      if (q.id <= ran.current) continue; // strict-mode / re-render safe
      runRef.current(q.effect, dispatch, state.ctx);
      last = q.id;
    }
    if (last > ran.current) {
      ran.current = last;
      raw({ kind: "drain", upTo: last });
    }
  }, [state.queue, state.ctx, dispatch]);

  return { ctx: state.ctx, dispatch, initPointer };
}
