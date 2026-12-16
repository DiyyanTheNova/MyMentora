// ---- Path: apps/web/src/components/whiteboard/slots/VectorDiagramSlot.tsx ----
import { TOKENS } from "@tutor/shared";
import type { VectorAction } from "../../../lib/layout/vector-layout";
import { layoutVectorDiagram } from "../../../lib/layout/vector-layout";
import { inkColor } from "../../../lib/layout/ink";
import { roughLine } from "../../../lib/rough/draw";
import { seedFromId } from "../../../lib/rough/seed";
import { FONT_HAND, FONT_UI } from "../../../lib/board-style";

export function VectorDiagramSlot({ action, width, highlightPart }: { action: VectorAction; width: number; highlightPart?: string }) {
  const L = layoutVectorDiagram(action, width);
  const seed = seedFromId(action.id, "axes");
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
        aria-label={action.title ?? action.vectors.map((v) => v.label ?? v.id).join(", ")}
        style={{ width: "100%", height: "auto", maxWidth: L.width, display: "block" }}
      >
        {L.axisX ? <path d={roughLine(seed, L.axisX.x1, L.axisX.y1, L.axisX.x2, L.axisX.y2)} fill="none" stroke={TOKENS.inkMuted} strokeWidth={1.25} /> : null}
        {L.axisY ? <path d={roughLine(seed + 1, L.axisY.x1, L.axisY.y1, L.axisY.x2, L.axisY.y2)} fill="none" stroke={TOKENS.inkMuted} strokeWidth={1.25} /> : null}
        {L.xTicks.map((t) => (
          <text key={`x${t.value}`} x={t.x} y={t.y} textAnchor="middle" fontSize={11} fill={TOKENS.inkMuted} fontFamily={FONT_UI}>
            {t.label}
          </text>
        ))}
        {L.yTicks.map((t) => (
          <text key={`y${t.value}`} x={t.x} y={t.y} textAnchor="end" fontSize={11} fill={TOKENS.inkMuted} fontFamily={FONT_UI}>
            {t.label}
          </text>
        ))}
        {L.angles.map((g) => (
          <g key={g.key}>
            <path d={g.d} fill="none" stroke={TOKENS.inkMuted} strokeWidth={1.5} />
            {g.label ? (
              <text x={g.labelX} y={g.labelY} textAnchor="middle" fontSize={13} fill={TOKENS.ink} fontFamily={FONT_HAND}>
                {g.label}
              </text>
            ) : null}
          </g>
        ))}
        {L.vectors.map((v) => {
          const color = inkColor(v.ink);
          return (
            <g key={v.id}>
              {highlightPart === v.id ? (
                <line x1={v.x1} y1={v.y1} x2={v.x2} y2={v.y2} stroke={TOKENS.marker} strokeWidth={10} strokeLinecap="round" opacity={0.7} />
              ) : null}
              <line x1={v.x1} y1={v.y1} x2={v.x2} y2={v.y2} stroke={color} strokeWidth={2.25} strokeLinecap="round" strokeDasharray={v.dashed ? "6 4" : undefined} />
              <polygon points={v.head} fill={color} />
              {v.label
                ? (() => {
                    const lw = Math.max(22, v.label.length * 8 + 10);
                    return (
                      <g>
                        <rect
                          x={v.labelX - lw / 2}
                          y={v.labelY - 10}
                          width={lw}
                          height={20}
                          rx={4}
                          fill={TOKENS.paper}
                          fillOpacity={0.92}
                        />
                        <text
                          x={v.labelX}
                          y={v.labelY}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={15}
                          fill={color}
                          fontFamily={FONT_HAND}
                        >
                          {v.label}
                        </text>
                      </g>
                    );
                  })()
                : null}
            </g>
          );
        })}
        {L.points.map((p) => (
          <g key={p.id}>
            {highlightPart === p.id ? <circle cx={p.x} cy={p.y} r={11} fill={TOKENS.marker} opacity={0.7} /> : null}
            <circle cx={p.x} cy={p.y} r={3.5} fill={TOKENS.ink} />
            {p.label ? (
              <text x={p.labelX} y={p.labelY} fontSize={14} fill={TOKENS.ink} fontFamily={FONT_HAND}>
                {p.label}
              </text>
            ) : null}
          </g>
        ))}
      </svg>
    </figure>
  );
}
