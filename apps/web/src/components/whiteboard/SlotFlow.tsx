// ---- Path: apps/web/src/components/whiteboard/SlotFlow.tsx ----
"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { TOKENS } from "@tutor/shared";
import type { BoardPlan } from "../../lib/layout/board-state";
import { DEFAULT_BOARD_WIDTH, bucketWidth } from "../../lib/layout/scale";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import { FONT_HAND } from "../../lib/board-style";
import { ActionRenderer } from "./ActionRenderer";
import { LivePencilCursor } from "./LivePencilCursor";
import { PenChoreographer, type PenTargets } from "./pen/PenChoreographer";
import { AnnotationLayer } from "./slots/AnnotationLayer";
import { CitationRow } from "./slots/CitationChip";

export type BlockActionKind = "explain" | "simpler" | "example";

export type SlotFlowProps = {
  plan: BoardPlan;
  onOpenPage?: ((page: number) => void) | undefined;
  onAnswer?: ((actionId: string, value: string) => void) | undefined;
  onBlockAction?: ((kind: BlockActionKind, label: string) => void) | undefined;
  autoScroll?: boolean;
  /** Playback reveal progress [0, 1] for the active step. Defaults to 1 (fully revealed). */
  stepProgress?: number | undefined;
  /** Actions belonging to the active step (used to build the sequential single-hand queue). */
  stepActions?: readonly { id: string; at?: number | undefined }[] | undefined;
  /** True when the live playback machine is currently paused. */
  paused?: boolean | undefined;
  /** Current playback speed multiplier (0.8x - 1.5x). */
  playbackRate?: number | undefined;
  /** True when rendering the actively playing step. */
  isLiveStep?: boolean | undefined;
  /** Optional active section card element so demo SVGs + slots share one exact local coordinate space. */
  cardContainerRef?: RefObject<HTMLElement | null> | undefined;
  /** Optional pencil cursor element mounted directly inside the active section card. */
  pencilRef?: RefObject<HTMLDivElement | null> | undefined;
  /** True on the first step of a slide so an inline demo SVG inside the card gets sketched first. */
  sketchSlideIllustration?: boolean | undefined;
};

const SVG_DRAW_TYPES = new Set([
  "plot_function",
  "draw_vector_diagram",
  "draw_timeline",
  "draw_flowchart",
  "draw_fraction_model",
  "draw_geometry",
]);

const TEXT_CLIP_TYPES = new Set(["write_text", "render_latex"]);

function describeSlot(slot: BoardPlan["slots"][number]): string {
  if (slot.kind === "citations") return "citations";
  const a = slot.action;
  if ("text" in a && typeof a.text === "string" && a.text.trim()) return a.text.trim().slice(0, 120);
  if ("latex" in a && typeof a.latex === "string" && a.latex.trim()) return a.latex.trim().slice(0, 120);
  if ("title" in a && typeof a.title === "string" && a.title.trim()) return a.title.trim().slice(0, 120);
  if ("prompt" in a && typeof a.prompt === "string" && a.prompt.trim()) return a.prompt.trim().slice(0, 120);
  return a.type.replace(/_/g, " ");
}

/** Auto-flow column. Measures its own width (bucketed) and delegates live sketching to PenChoreographer (zero rAF setState). */
export function SlotFlow({
  plan,
  onOpenPage,
  onAnswer,
  onBlockAction,
  autoScroll = true,
  stepProgress = 1,
  stepActions,
  paused = false,
  playbackRate = 1,
  isLiveStep = false,
  cardContainerRef,
  pencilRef,
  sketchSlideIllustration = false,
}: SlotFlowProps) {
  const { t } = useLocale();
  const hostRef = useRef<HTMLDivElement>(null);
  const localPencilRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const slotContentRefs = useRef(new Map<string, HTMLDivElement>());
  const choreographerRef = useRef<PenChoreographer | null>(null);
  const activeRunKeyRef = useRef<string | null>(null);
  const [width, setWidth] = useState(DEFAULT_BOARD_WIDTH);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const reduced = useReducedMotion();

  if (!choreographerRef.current) {
    choreographerRef.current = new PenChoreographer();
  }

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    if (el.clientWidth > 0) setWidth(bucketWidth(el.clientWidth));
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w !== undefined && w > 0) setWidth(bucketWidth(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const count = plan.slots.length;
  useEffect(() => {
    if (!autoScroll || count === 0) return;
    endRef.current?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
  }, [count, autoScroll, reduced]);

  const stepSignature = useMemo(
    () => (stepActions && stepActions.length > 0 ? stepActions.map((a) => a.id).join("|") : ""),
    [stepActions],
  );
  const animateEnabled = isLiveStep && !reduced && stepSignature.length > 0;

  // Keep playback rate and pause state synced directly on the ref controller (zero React re-renders per frame).
  useEffect(() => {
    choreographerRef.current?.setRate(playbackRate);
  }, [playbackRate]);

  useEffect(() => {
    choreographerRef.current?.setPaused(paused);
  }, [paused]);

  // Build and launch ONE sequential single-hand PenChoreographer queue per active step.
  // Re-runs only when the step changes, completes (FLUSH_STEP / stepProgress >= 1), or reduced-motion toggles.
  useLayoutEffect(() => {
    const ch = choreographerRef.current;
    if (!ch) return;

    if (!animateEnabled || stepProgress >= 1) {
      ch.flush();
      activeRunKeyRef.current = null;
      return;
    }

    const cardEl = cardContainerRef?.current ?? hostRef.current;
    const pencilEl = pencilRef?.current ?? localPencilRef.current;
    if (!cardEl || !pencilEl) {
      ch.flush();
      activeRunKeyRef.current = null;
      return;
    }

    // Avoid restarting mid-stroke while progress samples advance within the same step.
    const runKey = `${stepSignature}:${sketchSlideIllustration ? "ill" : "noill"}`;
    if (activeRunKeyRef.current === runKey && ch.isActive) {
      return;
    }

    const actionOrder = new Map<string, number>();
    stepActions?.forEach((a, idx) => actionOrder.set(a.id, idx));

    const targets: PenTargets["targets"] = [];

    if (sketchSlideIllustration) {
      const demoSvgWrap = cardEl.querySelector<HTMLElement>("[data-demo-svg]")?.parentElement;
      if (demoSvgWrap) {
        targets.push({ el: demoSvgWrap, kind: "svg" });
      }
    }

    const orderedSlots = plan.slots
      .filter((s): s is Extract<BoardPlan["slots"][number], { kind: "action" }> => {
        if (s.kind === "citations") return false;
        return actionOrder.has(s.action.id);
      })
      .sort((a, b) => (actionOrder.get(a.action.id) ?? 0) - (actionOrder.get(b.action.id) ?? 0));

    for (const slot of orderedSlots) {
      const el = slotContentRefs.current.get(slot.key);
      if (!el) continue;
      if (SVG_DRAW_TYPES.has(slot.action.type)) {
        targets.push({ el, kind: "svg" });
      } else if (TEXT_CLIP_TYPES.has(slot.action.type)) {
        targets.push({ el, kind: "text" });
      }
    }

    if (targets.length === 0) {
      ch.flush();
      activeRunKeyRef.current = null;
      return;
    }

    activeRunKeyRef.current = runKey;
    ch.start({ cardEl, pencilEl, targets }, { rate: playbackRate, paused });
  }, [
    animateEnabled,
    stepProgress >= 1,
    stepSignature,
    sketchSlideIllustration,
    plan.slots,
    cardContainerRef,
    pencilRef,
  ]);

  useEffect(() => {
    return () => {
      choreographerRef.current?.destroy();
    };
  }, []);

  return (
    <div ref={hostRef} className="relative mx-auto w-full max-w-[760px] space-y-5">
      {count === 0 ? (
        <p className="py-10 text-center text-xl" style={{ color: TOKENS.inkMuted, fontFamily: FONT_HAND }}>
          {t("board.empty")}
        </p>
      ) : (
        plan.slots.map((slot) => {
          const isSelected = !!onBlockAction && selectedKey === slot.key && slot.kind !== "citations";

          return (
            <motion.div
              key={slot.key}
              initial={reduced ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
              onClick={(e) => {
                if (!onBlockAction || slot.kind === "citations") return;
                e.stopPropagation();
                setSelectedKey((cur) => (cur === slot.key ? null : slot.key));
              }}
              className={
                onBlockAction && slot.kind !== "citations"
                  ? `relative rounded-xl p-1.5 transition ${
                      isSelected
                        ? "border border-dashed border-ink/35 bg-card/80"
                        : "border border-transparent hover:border-dashed hover:border-ink/20"
                    }`
                  : undefined
              }
            >
              {isSelected && (
                <div
                  data-capture-skip=""
                  onClick={(e) => e.stopPropagation()}
                  className="no-print absolute -top-10 left-2 z-20 inline-flex items-center gap-1 rounded-full bg-card px-2 py-1 text-xs font-semibold shadow-md"
                  style={{ border: `1px solid ${TOKENS.ink}`, color: TOKENS.ink }}
                >
                  <span className="rounded-full bg-paper px-2 py-0.5 text-[10px] font-bold tracking-wider text-ink-muted">
                    {t("board.askTag")}
                  </span>
                  {(["explain", "simpler", "example"] as const).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => {
                        setSelectedKey(null);
                        onBlockAction(kind, describeSlot(slot));
                      }}
                      className="rounded-full px-2.5 py-0.5 text-xs font-semibold text-ink transition hover:bg-paper"
                    >
                      {kind === "explain"
                        ? t("board.askExplain")
                        : kind === "simpler"
                          ? t("board.askSimpler")
                          : t("board.askExample")}
                    </button>
                  ))}
                </div>
              )}
              <div
                ref={(el) => {
                  if (el) slotContentRefs.current.set(slot.key, el);
                  else slotContentRefs.current.delete(slot.key);
                }}
              >
                {slot.kind === "citations" ? (
                  <CitationRow actions={slot.actions} onOpenPage={onOpenPage} />
                ) : (
                  <AnnotationLayer annotations={plan.annotations.get(slot.action.id) ?? []}>
                    <ActionRenderer
                      action={slot.action}
                      width={width}
                      annotations={plan.annotations.get(slot.action.id) ?? []}
                      onOpenPage={onOpenPage}
                      onAnswer={onAnswer}
                    />
                  </AnnotationLayer>
                )}
              </div>
            </motion.div>
          );
        })
      )}
      {!pencilRef && <LivePencilCursor ref={localPencilRef} paused={paused} />}
      <div ref={endRef} aria-hidden />
    </div>
  );
}
