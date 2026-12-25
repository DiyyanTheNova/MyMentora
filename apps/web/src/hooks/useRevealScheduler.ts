// ---- Path: apps/web/src/hooks/useRevealScheduler.ts ----
"use client";
import { useCallback, useRef, useState } from "react";
import { advanceReveal, createRevealPlan, flushReveal, type RevealPlan } from "../lib/playback/reveal-plan";

const EMPTY: ReadonlySet<string> = new Set();

export function useRevealScheduler() {
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(EMPTY);
  const [stepProgress, setStepProgress] = useState(1);
  const plan = useRef<RevealPlan | null>(null);

  const publish = useCallback(() => {
    setRevealed(plan.current ? new Set(plan.current.shown) : EMPTY);
    setStepProgress(plan.current ? plan.current.progress : 1);
  }, []);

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
      if (!pl || pl.key !== key) return;
      const prevProgress = pl.progress;
      const shownChanged = advanceReveal(pl, p);
      if (shownChanged || pl.progress !== prevProgress) {
        if (shownChanged) setRevealed(new Set(pl.shown));
        setStepProgress(pl.progress);
      }
    },
    [],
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
    setStepProgress(1);
  }, []);

  return { revealed, stepProgress, begin, progress, flush, reset };
}
export type RevealScheduler = ReturnType<typeof useRevealScheduler>;
