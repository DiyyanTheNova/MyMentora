// ---- Path: apps/web/src/components/whiteboard/slots/GeometrySlot.tsx ----
import { TOKENS } from "@tutor/shared";
import type { GeometryAction } from "../../../lib/layout/geometry-layout";
import { layoutGeometry } from "../../../lib/layout/geometry-layout";
import { inkColor } from "../../../lib/layout/ink";
import { FONT_HAND, FONT_UI } from "../../../lib/board-style";

export function GeometrySlot({ action, width, highlightPart }: { action: GeometryAction; width: number; highlightPart?: string }) {
  const L = layoutGeometry(action, width);
  return (
    <figure style={{ margin: 0 }}>
      {action.title ? (
        <figcaption className="mb-1 text-sm font-semibold" style={{ fontFamily: FONT_UI, color: TOKENS.ink }}>
          {action.title}
        </figcaption>
      ) : null}
      <svg
        viewBox={`0 0 ${L.width} ${L.height}`}
        role="img"
        aria-label={action.title ?? action.points.map((p) => p.label ?? p.id).join(" ")}
        style={{ width: "100%", height: "auto", maxWidth: L.width, display: "block", margin: "0 auto" }}
      >
        {L.shapes.map((s) => (
          <polygon
            key={s.id}
            points={s.points}
            fill={s.fill ? inkColor(s.ink) : "none"}
            fillOpacity={s.fill ? 0.12 : 0}
            stroke={inkColor(s.ink)}
            strokeWidth={2.25}
            strokeLinejoin="round"
          />
        ))}
        {L.segments.map((sg) => (
          <g key={sg.id}>
            <line
              x1={sg.x1} y1={sg.y1} x2={sg.x2} y2={sg.y2}
              stroke={inkColor(sg.ink)} strokeWidth={2} strokeLinecap="round" strokeDasharray={sg.dashed ? "6 4" : undefined}
            />
            {sg.label ? (
              <text x={sg.labelX} y={sg.labelY} textAnchor="middle" fontSize={14} fill={inkColor(sg.ink)} fontFamily={FONT_HAND}>
                {sg.label}
              </text>
            ) : null}
          </g>
        ))}
        {L.marks.map((mk) => (
          <g key={mk.key}>
            {mk.paths.map((d, i) => (
              <path key={i} d={d} fill="none" stroke={TOKENS.ink} strokeWidth={1.5} />
            ))}
            {mk.label ? (
              <text x={mk.labelX} y={mk.labelY} textAnchor="middle" fontSize={13} fill={TOKENS.ink} fontFamily={FONT_HAND}>
                {mk.label}
              </text>
            ) : null}
          </g>
        ))}
        {L.points.map((p) => (
          <g key={p.id}>
            {highlightPart === p.id ? <circle cx={p.x} cy={p.y} r={12} fill={TOKENS.marker} opacity={0.75} /> : null}
            <circle cx={p.x} cy={p.y} r={3.5} fill={TOKENS.ink} />
            {p.label ? (
              <text x={p.labelX} y={p.labelY} textAnchor="middle" fontSize={16} fontWeight={600} fill={TOKENS.ink} fontFamily={FONT_HAND}>
                {p.label}
              </text>
            ) : null}
          </g>
        ))}
      </svg>
    </figure>
  );
}
