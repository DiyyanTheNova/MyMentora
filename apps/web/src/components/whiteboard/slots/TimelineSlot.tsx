// ---- Path: apps/web/src/components/whiteboard/slots/TimelineSlot.tsx ----
import { TOKENS } from "@tutor/shared";
import type { TimelineAction } from "../../../lib/layout/timeline-layout";
import { layoutTimeline } from "../../../lib/layout/timeline-layout";
import { roughLine } from "../../../lib/rough/draw";
import { seedFromId } from "../../../lib/rough/seed";
import { FONT_HAND, FONT_UI } from "../../../lib/board-style";

export function TimelineSlot({ action, width, highlightPart }: { action: TimelineAction; width: number; highlightPart?: string }) {
  const L = layoutTimeline(action, width);
  return (
    <figure style={{ margin: 0 }}>
      <svg
        viewBox={`0 0 ${L.width} ${L.height}`}
        role="img"
        aria-label={action.events.map((e) => `${e.date_label}: ${e.label}`).join("; ")}
        style={{ width: "100%", height: "auto", maxWidth: L.width, display: "block" }}
      >
        <path d={roughLine(seedFromId(action.id, "axis"), L.axis.x1, L.axis.y1, L.axis.x2, L.axis.y2)} fill="none" stroke={TOKENS.ink} strokeWidth={2} />
        {L.events.map((e) => {
          const hot = e.emphasis;
          const picked = highlightPart === e.id;
          return (
            <g key={e.id}>
              {picked ? <circle cx={e.x} cy={e.y} r={14} fill={TOKENS.marker} opacity={0.75} /> : null}
              <circle cx={e.x} cy={e.y} r={hot ? 8 : 6} fill={hot ? TOKENS.coral : TOKENS.card} stroke={hot ? TOKENS.coral : TOKENS.ink} strokeWidth={2} />
              <text x={e.dateX} y={e.dateY} textAnchor={e.anchor} fontSize={12} fontWeight={700} fill={hot ? TOKENS.coral : TOKENS.ink} fontFamily={FONT_UI}>
                {e.dateLabel}
              </text>
              <text textAnchor={e.anchor} fontSize={14} fill={TOKENS.ink} fontFamily={FONT_HAND}>
                {e.labelLines.map((line, i) => (
                  <tspan key={i} x={e.labelX} y={e.labelY + i * 15}>
                    {line}
                  </tspan>
                ))}
              </text>
              {e.detailLines.length ? (
                <text textAnchor={e.anchor} fontSize={12} fill={TOKENS.inkMuted} fontFamily={FONT_UI}>
                  {e.detailLines.map((line, i) => (
                    <tspan key={i} x={e.labelX} y={e.detailY + i * 14}>
                      {line}
                    </tspan>
                  ))}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
