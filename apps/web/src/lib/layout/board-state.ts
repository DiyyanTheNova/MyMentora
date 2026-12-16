// ---- Path: apps/web/src/lib/layout/board-state.ts ----
import type { AnnotateTargetAction, CanvasAction, Slide, SourceCitationAction } from "@tutor/shared";

/** I-4: the main board is a pure function of (pointer, revealedActionIds). Earlier steps are always complete. */
export function boardActions(slide: Slide, stepIndex: number, revealed?: ReadonlySet<string>): CanvasAction[] {
  const out: CanvasAction[] = [];
  const last = Math.min(stepIndex, slide.steps.length - 1);
  for (let i = 0; i <= last; i += 1) {
    const step = slide.steps[i];
    if (!step) continue;
    for (const a of step.canvas_actions) {
      if (i < stepIndex || revealed === undefined || revealed.has(a.id)) out.push(a);
    }
  }
  return out;
}

export type BoardAction = Exclude<CanvasAction, AnnotateTargetAction | SourceCitationAction>;
export type BoardSlot =
  | { key: string; kind: "action"; action: BoardAction }
  | { key: string; kind: "citations"; actions: SourceCitationAction[] };
export type BoardPlan = { slots: BoardSlot[]; annotations: Map<string, AnnotateTargetAction[]> };

/**
 * Auto-flow plan: one vertical slot per action; consecutive citations collapse into one row;
 * annotations attach to an EARLIER slot (unknown targets are dropped).
 */
export function planBoard(actions: readonly CanvasAction[]): BoardPlan {
  const slots: BoardSlot[] = [];
  const annotations = new Map<string, AnnotateTargetAction[]>();
  const seen = new Set<string>();
  for (const a of actions) {
    if (a.type === "annotate_target") {
      if (seen.has(a.target_id)) annotations.set(a.target_id, [...(annotations.get(a.target_id) ?? []), a]);
      continue;
    }
    if (a.type === "source_citation") {
      const prev = slots[slots.length - 1];
      if (prev && prev.kind === "citations") prev.actions.push(a);
      else slots.push({ key: a.id, kind: "citations", actions: [a] });
      continue;
    }
    seen.add(a.id);
    slots.push({ key: a.id, kind: "action", action: a });
  }
  return { slots, annotations };
}
