// ---- Path: apps/web/src/components/whiteboard/SlotFlow.tsx ----
"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { TOKENS } from "@tutor/shared";
import type { BoardPlan } from "../../lib/layout/board-state";
import { DEFAULT_BOARD_WIDTH, bucketWidth } from "../../lib/layout/scale";
import {
  computeActionLocalProgress,
  computeActionRevealWindows,
} from "../../lib/playback/reveal-plan";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import { FONT_HAND } from "../../lib/board-style";
import { ActionRenderer } from "./ActionRenderer";
import { LivePencilCursor } from "./LivePencilCursor";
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
  /** Actions belonging to the active step (used to compute per-action reveal windows). */
  stepActions?: readonly { id: string; at?: number | undefined }[] | undefined;
  /** True when the live playback machine is currently paused. */
  paused?: boolean | undefined;
  /** Current playback speed multiplier (0.8x - 1.5x). */
  playbackRate?: number | undefined;
  /** True when rendering the actively playing step. */
  isLiveStep?: boolean | undefined;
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

type SavedSvgStyle = {
  dasharray: string;
  dashoffset: string;
  opacity: string;
};

function restoreSvgElement(
  el: SVGGeometryElement,
  savedMap: WeakMap<SVGGeometryElement, SavedSvgStyle>,
): void {
  const orig = savedMap.get(el);
  if (!orig) return;
  el.style.strokeDasharray = orig.dasharray;
  el.style.strokeDashoffset = orig.dashoffset;
  el.style.opacity = orig.opacity;
}

function getStrokeablePrimitives(root: HTMLElement): SVGGeometryElement[] {
  const nodes = root.querySelectorAll<SVGGeometryElement>(
    "svg path, svg line, svg polyline, svg polygon, svg circle, svg ellipse, svg rect",
  );
  const out: SVGGeometryElement[] = [];
  nodes.forEach((el) => {
    if (typeof el.getTotalLength !== "function") return;
    const strokeAttr = (el.getAttribute("stroke") ?? el.style.stroke ?? "").trim().toLowerCase();
    if (!strokeAttr || strokeAttr === "none" || strokeAttr === "transparent") return;
    try {
      const len = el.getTotalLength();
      if (Number.isFinite(len) && len > 2) out.push(el);
    } catch {
      /* ignore unrendered SVG geometry */
    }
  });
  return out;
}

function computeLineReveal(
  el: HTMLElement | undefined,
  localProgress: number,
): { lineCount: number; activeRow: number; rowFrac: number; clipPath: string } {
  const h = el?.offsetHeight ?? 28;
  const parsedLineH = el ? Number.parseFloat(window.getComputedStyle(el).lineHeight) : 28;
  const approxLineH = Number.isFinite(parsedLineH) && parsedLineH >= 16 ? parsedLineH : 32;
  const lineCount = Math.max(1, Math.min(8, Math.round(h / approxLineH)));
  if (lineCount <= 1) {
    return {
      lineCount: 1,
      activeRow: 0,
      rowFrac: localProgress,
      clipPath: `inset(0 ${Math.max(0, 100 - localProgress * 100).toFixed(2)}% 0 0)`,
    };
  }
  const scaled = localProgress * lineCount;
  const activeRow = Math.min(lineCount - 1, Math.floor(scaled));
  const rowFrac = Math.min(1, Math.max(0, scaled - activeRow));
  const topPct = ((activeRow / lineCount) * 100).toFixed(2);
  const botPct = (((activeRow + 1) / lineCount) * 100).toFixed(2);
  const rightPct = (rowFrac * 100).toFixed(2);
  // Staircase polygon keeps completed lines 100% visible while revealing ONLY the active line left→right.
  const clipPath = `polygon(0% 0%, 100% 0%, 100% ${topPct}%, ${rightPct}% ${topPct}%, ${rightPct}% ${botPct}%, 0% ${botPct}%)`;
  return { lineCount, activeRow, rowFrac, clipPath };
}

function describeSlot(slot: BoardPlan["slots"][number]): string {
  if (slot.kind === "citations") return "citations";
  const a = slot.action;
  if ("text" in a && typeof a.text === "string" && a.text.trim()) return a.text.trim().slice(0, 120);
  if ("latex" in a && typeof a.latex === "string" && a.latex.trim()) return a.latex.trim().slice(0, 120);
  if ("title" in a && typeof a.title === "string" && a.title.trim()) return a.title.trim().slice(0, 120);
  if ("prompt" in a && typeof a.prompt === "string" && a.prompt.trim()) return a.prompt.trim().slice(0, 120);
  return a.type.replace(/_/g, " ");
}

/** Auto-flow column. Measures its own width (bucketed) and hands it to the deterministic layout engines. */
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
}: SlotFlowProps) {
  const { t } = useLocale();
  const hostRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const slotContentRefs = useRef(new Map<string, HTMLDivElement>());
  const savedSvgStyles = useRef(new WeakMap<SVGGeometryElement, SavedSvgStyle>());
  const animatedSvgEls = useRef<SVGGeometryElement[]>([]);
  const [width, setWidth] = useState(DEFAULT_BOARD_WIDTH);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [smoothProgress, setSmoothProgress] = useState(isLiveStep ? stepProgress : 1);
  const [pencil, setPencil] = useState<{ x: number; y: number; visible: boolean }>({
    x: 0,
    y: 0,
    visible: false,
  });
  const reduced = useReducedMotion();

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

  const animateEnabled = isLiveStep && !reduced && Boolean(stepActions?.length);

  // Smoothly chase playback stepProgress via rAF; freeze on pause; snap to 1 on FLUSH_STEP / reduced motion.
  useEffect(() => {
    if (!animateEnabled || stepProgress >= 1) {
      setSmoothProgress(1);
      return;
    }
    if (paused) {
      return;
    }
    let rafId = 0;
    let lastTs = performance.now();
    const rate = Math.max(0.8, Math.min(1.5, playbackRate));

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      let keepGoing = false;
      setSmoothProgress((prev) => {
        // New step started
        if (stepProgress < prev - 0.25) {
          keepGoing = true;
          return stepProgress;
        }
        const diff = stepProgress - prev;
        if (diff <= 0.002) {
          return stepProgress;
        }
        keepGoing = true;
        // Ease smoothly toward target scaled by playback rate
        const step = Math.max(dt * 0.42 * rate, diff * Math.min(1, dt * 8 * rate));
        return Math.min(stepProgress, prev + step);
      });
      if (keepGoing) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [animateEnabled, stepProgress, paused, playbackRate]);

  const revealWindows = useMemo(() => {
    if (!stepActions || stepActions.length === 0) return new Map<string, { id: string; start: number; end: number }>();
    const map = new Map<string, { id: string; start: number; end: number }>();
    for (const w of computeActionRevealWindows(stepActions)) {
      map.set(w.id, w);
    }
    return map;
  }, [stepActions]);

  // Restore any previously dashed SVG primitives whenever the live step completes or switches off.
  useLayoutEffect(() => {
    const restoreAll = () => {
      for (const el of animatedSvgEls.current) {
        restoreSvgElement(el, savedSvgStyles.current);
      }
      animatedSvgEls.current = [];
    };

    if (!animateEnabled || smoothProgress >= 1) {
      restoreAll();
      setPencil((cur) => (cur.visible ? { ...cur, visible: false } : cur));
      return;
    }

    const host = hostRef.current;
    if (!host) return;
    const hostRect = host.getBoundingClientRect();
    const scaleX = host.offsetWidth > 0 && hostRect.width > 0 ? hostRect.width / host.offsetWidth : 1;
    const scaleY = host.offsetHeight > 0 && hostRect.height > 0 ? hostRect.height / host.offsetHeight : 1;

    // Pick the active action currently drawing/writing (0 <= localProgress < 1)
    let activeSlot: Extract<BoardPlan["slots"][number], { kind: "action" }> | null = null;
    let activeProgress = 1;
    for (const slot of plan.slots) {
      if (slot.kind === "citations") continue;
      const win = revealWindows.get(slot.action.id);
      if (!win) continue;
      const lp = computeActionLocalProgress(win, smoothProgress);
      if (lp < 1) {
        activeSlot = slot;
        activeProgress = lp;
        break;
      }
    }

    if (!activeSlot) {
      restoreAll();
      setPencil((cur) => (cur.visible ? { ...cur, visible: false } : cur));
      return;
    }

    const slotEl = slotContentRefs.current.get(activeSlot.key);
    if (!slotEl) {
      restoreAll();
      setPencil((cur) => (cur.visible ? { ...cur, visible: false } : cur));
      return;
    }

    const actionType = activeSlot.action.type;

    if (SVG_DRAW_TYPES.has(actionType)) {
      restoreAll();
      const prims = getStrokeablePrimitives(slotEl);
      animatedSvgEls.current = prims;

      if (prims.length > 0) {
        const lengths = prims.map((el) => {
          if (!savedSvgStyles.current.has(el)) {
            savedSvgStyles.current.set(el, {
              dasharray: el.style.strokeDasharray,
              dashoffset: el.style.strokeDashoffset,
              opacity: el.style.opacity,
            });
          }
          try {
            return el.getTotalLength();
          } catch {
            return 0;
          }
        });
        const totalLen = lengths.reduce((sum, l) => sum + l, 0);
        const targetLen = activeProgress * totalLen;

        let cum = 0;
        let tipX: number | null = null;
        let tipY: number | null = null;

        for (let i = 0; i < prims.length; i += 1) {
          const el = prims[i]!;
          const len = lengths[i]!;
          const start = cum;
          const end = cum + len;
          cum = end;

          if (targetLen >= end) {
            restoreSvgElement(el, savedSvgStyles.current);
          } else if (targetLen <= start) {
            el.style.strokeDasharray = `${len} ${len}`;
            el.style.strokeDashoffset = `${len}`;
            el.style.opacity = "0";
          } else {
            const localLen = targetLen - start;
            el.style.strokeDasharray = `${len} ${len}`;
            el.style.strokeDashoffset = `${len - localLen}`;
            el.style.opacity = "1";
            if (typeof el.getPointAtLength === "function") {
              try {
                const pt = el.getPointAtLength(localLen);
                const ctm = typeof el.getScreenCTM === "function" ? el.getScreenCTM() : null;
                if (ctm) {
                  const sx = pt.x * ctm.a + pt.y * ctm.c + ctm.e;
                  const sy = pt.x * ctm.b + pt.y * ctm.d + ctm.f;
                  tipX = (sx - hostRect.left) / scaleX;
                  tipY = (sy - hostRect.top) / scaleY;
                }
              } catch {
                /* fallback handled below */
              }
            }
          }
        }

        if (tipX !== null && tipY !== null) {
          setPencil({ x: tipX, y: tipY, visible: true });
          return;
        }
      }
      // Fallback: glide across top-left to bottom-right of SVG slot if no strokeable CTM available
      const sr = slotEl.getBoundingClientRect();
      setPencil({
        x: (sr.left - hostRect.left) / scaleX + (sr.width / scaleX) * activeProgress,
        y: (sr.top - hostRect.top) / scaleY + (sr.height / scaleY) * 0.5,
        visible: true,
      });
      return;
    }

    restoreAll();
    if (TEXT_CLIP_TYPES.has(actionType)) {
      const sr = slotEl.getBoundingClientRect();
      const left = (sr.left - hostRect.left) / scaleX;
      const top = (sr.top - hostRect.top) / scaleY;
      const w = sr.width / scaleX;
      const h = sr.height / scaleY;
      const lr = computeLineReveal(slotEl, activeProgress);
      const lineH = h / lr.lineCount;
      const wobble = paused ? 0 : Math.sin(lr.rowFrac * Math.PI * 8) * 2.5;
      setPencil({
        x: left + Math.max(8, w * lr.rowFrac),
        y: top + (lr.activeRow + 0.55) * lineH + wobble,
        visible: true,
      });
      return;
    }

    setPencil((cur) => (cur.visible ? { ...cur, visible: false } : cur));
  }, [animateEnabled, smoothProgress, plan.slots, revealWindows, paused]);

  useEffect(() => {
    const saved = savedSvgStyles.current;
    return () => {
      for (const el of animatedSvgEls.current) {
        restoreSvgElement(el, saved);
      }
      animatedSvgEls.current = [];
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
          const win = slot.kind !== "citations" ? revealWindows.get(slot.action.id) : undefined;
          const localProgress =
            animateEnabled && win && smoothProgress < 1
              ? computeActionLocalProgress(win, smoothProgress)
              : 1;
          const applyClip =
            slot.kind !== "citations" &&
            TEXT_CLIP_TYPES.has(slot.action.type) &&
            animateEnabled &&
            localProgress < 1;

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
                style={
                  applyClip
                    ? {
                        clipPath: computeLineReveal(slotContentRefs.current.get(slot.key), localProgress).clipPath,
                        willChange: "clip-path",
                      }
                    : undefined
                }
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
      <LivePencilCursor x={pencil.x} y={pencil.y} visible={pencil.visible && !reduced} paused={paused} />
      <div ref={endRef} aria-hidden />
    </div>
  );
}
