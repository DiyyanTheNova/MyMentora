// ---- Path: apps/web/src/components/whiteboard/Whiteboard.tsx ----
"use client";
import { useMemo } from "react";
import type { Slide } from "@tutor/shared";
import { TOKENS } from "@tutor/shared";
import { boardActions, planBoard } from "../../lib/layout/board-state";
import { FONT_DISPLAY } from "../../lib/board-style";
import { SlotFlow } from "./SlotFlow";

export type WhiteboardProps = {
  slide: Slide;
  stepIndex: number;
  /** Ids revealed so far in the CURRENT step (M5 reveal scheduler). Omit = whole step visible. */
  revealed?: ReadonlySet<string> | undefined;
  onOpenPage?: ((page: number) => void) | undefined;
  onAnswer?: ((actionId: string, value: string) => void) | undefined;
};

/** Board root. Scrolls inside; #board-capture-root wraps the full content (and paints its own paper) for Circle & Ask (R-12). */
export function Whiteboard({ slide, stepIndex, revealed, onOpenPage, onAnswer }: WhiteboardProps) {
  const plan = useMemo(() => planBoard(boardActions(slide, stepIndex, revealed)), [slide, stepIndex, revealed]);
  return (
    <div className="h-full overflow-y-auto overscroll-contain">
      <div
        id="board-capture-root"
        className="min-h-full px-4 py-5 sm:px-8 sm:py-7"
        style={{
          backgroundColor: TOKENS.paper,
          backgroundImage: `radial-gradient(circle, ${TOKENS.dotGrid} 1.1px, transparent 1.3px)`,
          backgroundSize: `${TOKENS.dotSpacingPx}px ${TOKENS.dotSpacingPx}px`,
        }}
      >
        <h2
          className="mx-auto mb-5 w-full max-w-[760px] text-sm font-semibold uppercase tracking-wider"
          style={{ fontFamily: FONT_DISPLAY, color: TOKENS.inkMuted }}
        >
          {slide.title}
        </h2>
        <SlotFlow plan={plan} onOpenPage={onOpenPage} onAnswer={onAnswer} />
      </div>
    </div>
  );
}
