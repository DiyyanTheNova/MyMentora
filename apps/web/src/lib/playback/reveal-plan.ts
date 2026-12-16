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
  plan.progress = 1;
  return changed;
}
