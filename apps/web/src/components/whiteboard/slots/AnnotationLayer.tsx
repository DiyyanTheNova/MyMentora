// ---- Path: apps/web/src/components/whiteboard/slots/AnnotationLayer.tsx ----
import type { ReactNode } from "react";
import { ArrowUp } from "lucide-react";
import type { AnnotateTargetAction } from "@tutor/shared";
import { TOKENS } from "@tutor/shared";
import { roughEllipse, roughLine } from "../../../lib/rough/draw";
import { seedFromId } from "../../../lib/rough/seed";
import { FONT_HAND } from "../../../lib/board-style";

/**
 * Draws annotate_target actions over their target slot. When `target_part` is set the diagram slot emphasises
 * that part itself, so only the note is drawn here. Never mutates the target (I-4); overlays ignore pointer events.
 */
export function AnnotationLayer({ annotations, children }: { annotations: readonly AnnotateTargetAction[]; children: ReactNode }) {
  if (annotations.length === 0) return <>{children}</>;
  return (
    <div>
      <div className="relative" style={{ isolation: "isolate" }}>
        {annotations.map((a) => {
          if (a.target_part !== undefined) return null;
          const seed = seedFromId(a.id, "annot");
          if (a.kind === "highlight") {
            return (
              <span key={a.id} aria-hidden className="pointer-events-none absolute -inset-x-1 -inset-y-0.5 rounded" style={{ background: TOKENS.marker, opacity: 0.5, zIndex: -1 }} />
            );
          }
          if (a.kind === "underline") {
            return (
              <svg key={a.id} aria-hidden viewBox="0 0 100 6" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 -bottom-1.5 h-2 w-full">
                <path d={roughLine(seed, 2, 3, 98, 3)} fill="none" stroke={TOKENS.coral} strokeWidth={2} vectorEffect="non-scaling-stroke" />
              </svg>
            );
          }
          if (a.kind === "circle") {
            return (
              <svg key={a.id} aria-hidden viewBox="0 0 100 40" preserveAspectRatio="none" className="pointer-events-none absolute -inset-2 h-[calc(100%+1rem)] w-[calc(100%+1rem)]">
                <path d={roughEllipse(seed, 50, 20, 94, 34)} fill="none" stroke={TOKENS.coral} strokeWidth={2} vectorEffect="non-scaling-stroke" />
              </svg>
            );
          }
          return null;
        })}
        {children}
      </div>
      {annotations.map((a) =>
        a.note || a.kind === "arrow" ? (
          <p key={`${a.id}_note`} className="mt-1.5 flex items-center gap-1 text-base" style={{ fontFamily: FONT_HAND, color: TOKENS.coral }}>
            {a.kind === "arrow" ? <ArrowUp size={16} aria-hidden /> : null}
            {a.note}
          </p>
        ) : null,
      )}
    </div>
  );
}
