// ---- Path: apps/web/src/hooks/useRevealScheduler.ts ----
"use client";
import { useCallback, useRef, useState } from "react";
import { advanceReveal, createRevealPlan, flushReveal, type RevealPlan } from "../lib/playback/reveal-plan";

const EMPTY: ReadonlySet<string> = new Set();

export function useRevealScheduler() {
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(EMPTY);
  const plan = useRef<RevealPlan | null>(null);

  const publish = useCallback(() => setRevealed(plan.current ? new Set(plan.current.shown) : EMPTY), []);

  const begin = useCallback(
    (key: string, actions: readonly { id: string; at?: number | undefined }[]) => {
      plan.current = createRevealPlan(key, actions);
      publish();
    },
    [publish],
  );

  const progress = useCallback(
    (key: string, p: number) => {
      const pl = plan.current;
      if (pl && pl.key === key && advanceReveal(pl, p)) publish();
    },
    [publish],
  );

  /** Without a key: flush whatever step is current (used by FLUSH_STEP). */
  const flush = useCallback(
    (key?: string) => {
      const pl = plan.current;
      if (pl && (key === undefined || pl.key === key) && flushReveal(pl)) publish();
    },
    [publish],
  );

  const reset = useCallback(() => {
    plan.current = null;
    setRevealed(EMPTY);
  }, []);

  return { revealed, begin, progress, flush, reset };
}
export type RevealScheduler = ReturnType<typeof useRevealScheduler>;
