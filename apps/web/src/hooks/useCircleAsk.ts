// ---- Path: apps/web/src/hooks/useCircleAsk.ts ----
"use client";
import { useCallback, useRef, useState } from "react";
import { captureBoard, type BoardSnapshot } from "../components/overlay/capture-board";
import type { Stroke, StrokePoint } from "../lib/overlay/stroke-path";

const MAX_STROKES = 40;
const MAX_POINTS = 1500;

export function useCircleAsk() {
  const strokesRef = useRef<Stroke[]>([]);
  const snapshotRef = useRef<BoardSnapshot | null>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);

  const commit = useCallback((next: Stroke[]) => {
    strokesRef.current = next;
    setStrokes(next);
  }, []);

  const begin = useCallback(
    (pt: StrokePoint) => {
      if (strokesRef.current.length >= MAX_STROKES) return;
      commit([...strokesRef.current, { points: [pt] }]);
    },
    [commit],
  );

  const extend = useCallback(
    (pt: StrokePoint) => {
      const cur = strokesRef.current;
      const last = cur[cur.length - 1];
      if (!last || last.points.length >= MAX_POINTS) return;
      commit([...cur.slice(0, -1), { points: [...last.points, pt] }]);
    },
    [commit],
  );

  const undo = useCallback(() => commit(strokesRef.current.slice(0, -1)), [commit]);

  /** CLEAR_STROKES. Also drops the snapshot. */
  const clear = useCallback(() => {
    snapshotRef.current = null;
    commit([]);
  }, [commit]);

  /** CAPTURE_SNAPSHOT → resolves the SNAPSHOT_RESULT.ok flag. */
  const capture = useCallback(async (): Promise<boolean> => {
    const snap = await captureBoard(strokesRef.current);
    snapshotRef.current = snap;
    return snap !== null;
  }, []);

  const getSnapshot = useCallback(() => snapshotRef.current, []);
  const strokeCount = useCallback(() => strokesRef.current.length, []);

  return { strokes, begin, extend, undo, clear, capture, getSnapshot, strokeCount };
}
export type CircleAsk = ReturnType<typeof useCircleAsk>;
