// ---- Path: apps/web/src/lib/playback/reveal-plan.ts ----
// Pure reveal logic (§5.6): `at` fractions → reveals; FLUSH guarantees completeness; keyed by action id.
export type RevealPlan = {
  key: string; // `${epoch}:…` — stale ticks from a cancelled step carry an old key and are dropped (I-6)
  entries: { id: string; at: number }[];
  progress: number;
  shown: Set<string>;
};

export function createRevealPlan(key: string, actions: readonly { id: string; at?: number | undefined }[]): RevealPlan {
  const plan: RevealPlan = {
    key,
    entries: actions.map((a) => ({ id: a.id, at: a.at ?? 0 })).sort((a, b) => a.at - b.at),
    progress: 0,
    shown: new Set(),
  };
  advanceReveal(plan, 0);
  return plan;
}

/** Monotonic: a regressing sample is ignored. Returns true if something new was revealed. */
export function advanceReveal(plan: RevealPlan, p: number): boolean {
  plan.progress = Math.max(plan.progress, Math.min(1, Math.max(0, p)));
  let changed = false;
  for (const e of plan.entries) {
    if (e.at <= plan.progress && !plan.shown.has(e.id)) {
      plan.shown.add(e.id);
      changed = true;
    }
  }
  return changed;
}

/** Reveal everything remaining. Idempotent (R-04). */
export function flushReveal(plan: RevealPlan): boolean {
  let changed = false;
  for (const e of plan.entries) {
    if (!plan.shown.has(e.id)) {
      plan.shown.add(e.id);
      changed = true;
    }
  }
  if (plan.progress !== 1) changed = true;
  plan.progress = 1;
  return changed;
}

export type ActionRevealWindow = {
  id: string;
  start: number;
  end: number;
};

/**
 * Partitions [0, 1] into sequential animation windows ordered by each action's `at` fraction.
 * Actions sharing the same `at` value split their span evenly so each draws cleanly in turn.
 */
export function computeActionRevealWindows(
  actions: readonly { id: string; at?: number | undefined }[],
): ActionRevealWindow[] {
  if (actions.length === 0) return [];
  const sorted = actions
    .map((a, idx) => ({
      id: a.id,
      at: Math.min(1, Math.max(0, a.at ?? 0)),
      idx,
    }))
    .sort((a, b) => a.at - b.at || a.idx - b.idx);

  const windows: ActionRevealWindow[] = [];
  let i = 0;
  while (i < sorted.length) {
    const groupAt = sorted[i]!.at;
    let j = i;
    while (j < sorted.length && sorted[j]!.at === groupAt) j += 1;
    const nextAt = j < sorted.length ? sorted[j]!.at : 1;
    const spanEnd = nextAt > groupAt ? nextAt : 1;
    const count = j - i;
    const slice = (spanEnd - groupAt) / count;
    for (let k = 0; k < count; k += 1) {
      const start = groupAt + k * slice;
      const end = k === count - 1 ? spanEnd : start + slice;
      windows.push({ id: sorted[i + k]!.id, start, end: Math.max(start, end) });
    }
    i = j;
  }
  return windows;
}

/** Computes [0, 1] local draw/write progress for a single action window given step progress. */
export function computeActionLocalProgress(window: ActionRevealWindow, stepProgress: number): number {
  if (stepProgress >= window.end) return 1;
  if (stepProgress <= window.start) return 0;
  const span = window.end - window.start;
  if (span <= 0) return 1;
  return Math.min(1, Math.max(0, (stepProgress - window.start) / span));
}
