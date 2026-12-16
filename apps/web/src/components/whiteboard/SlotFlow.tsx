// ---- Path: apps/web/src/components/whiteboard/SlotFlow.tsx ----
"use client";
import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { TOKENS } from "@tutor/shared";
import type { BoardPlan } from "../../lib/layout/board-state";
import { DEFAULT_BOARD_WIDTH, bucketWidth } from "../../lib/layout/scale";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import { FONT_HAND } from "../../lib/board-style";
import { ActionRenderer } from "./ActionRenderer";
import { AnnotationLayer } from "./slots/AnnotationLayer";
import { CitationRow } from "./slots/CitationChip";

export type BlockActionKind = "explain" | "simpler" | "example";

export type SlotFlowProps = {
  plan: BoardPlan;
  onOpenPage?: ((page: number) => void) | undefined;
  onAnswer?: ((actionId: string, value: string) => void) | undefined;
  onBlockAction?: ((kind: BlockActionKind, label: string) => void) | undefined;
  autoScroll?: boolean;
};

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
export function SlotFlow({ plan, onOpenPage, onAnswer, onBlockAction, autoScroll = true }: SlotFlowProps) {
  const { t } = useLocale();
  const hostRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(DEFAULT_BOARD_WIDTH);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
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

  return (
    <div ref={hostRef} className="mx-auto w-full max-w-[760px] space-y-5">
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
            </motion.div>
          );
        })
      )}
      <div ref={endRef} aria-hidden />
    </div>
  );
}
