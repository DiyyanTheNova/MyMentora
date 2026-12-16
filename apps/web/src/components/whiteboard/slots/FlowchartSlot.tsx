// ---- Path: apps/web/src/components/whiteboard/slots/FlowchartSlot.tsx ----
import { TOKENS } from "@tutor/shared";
import type { FlowAction, FlowNodeOut } from "../../../lib/layout/flowchart-layout";
import { layoutFlowchart } from "../../../lib/layout/flowchart-layout";
import { roughEllipse, roughPolygon, roughRect } from "../../../lib/rough/draw";
import { seedFromId } from "../../../lib/rough/seed";
import { FONT_HAND, FONT_UI } from "../../../lib/board-style";

function Shape({ n, seed, hot }: { n: FlowNodeOut; seed: number; hot: boolean }) {
  const x = n.cx - n.w / 2;
  const y = n.cy - n.h / 2;
  const fill = hot ? TOKENS.marker : TOKENS.card;
  const stroke = { fill: "none", stroke: TOKENS.ink, strokeWidth: 1.5 } as const;
  if (n.kind === "decision" || n.kind === "io") {
    const pts: Array<[number, number]> =
      n.kind === "decision"
        ? [[n.cx, y], [x + n.w, n.cy], [n.cx, y + n.h], [x, n.cy]]
        : [[x + 12, y], [x + n.w, y], [x + n.w - 12, y + n.h], [x, y + n.h]];
    return (
      <>
        <polygon points={pts.map((p) => p.join(",")).join(" ")} fill={fill} />
        <path d={roughPolygon(seed, pts)} {...stroke} />
      </>
    );
  }
  if (n.kind === "start_end") {
    return (
      <>
        <ellipse cx={n.cx} cy={n.cy} rx={n.w / 2} ry={n.h / 2} fill={fill} />
        <path d={roughEllipse(seed, n.cx, n.cy, n.w, n.h)} {...stroke} />
      </>
    );
  }
  return (
    <>
      <rect x={x} y={y} width={n.w} height={n.h} rx={4} fill={fill} />
      <path d={roughRect(seed, x, y, n.w, n.h)} {...stroke} />
    </>
  );
}

export function FlowchartSlot({ action, width, highlightPart }: { action: FlowAction; width: number; highlightPart?: string }) {
  const L = layoutFlowchart(action, width);
  return (
    <figure style={{ margin: 0 }}>
      <svg
        viewBox={`0 0 ${L.width} ${L.height}`}
        role="img"
        aria-label={action.nodes.map((n) => n.label).join(" → ")}
        style={{ width: "100%", height: "auto", maxWidth: L.width, display: "block", margin: "0 auto" }}
      >
        {L.edges.map((e) => (
          <g key={e.key}>
            <path d={e.d} fill="none" stroke={TOKENS.inkMuted} strokeWidth={1.75} strokeDasharray={e.back ? "5 4" : undefined} />
            <polygon points={e.head} fill={TOKENS.inkMuted} />
            {e.label
              ? (() => {
                  const lw = Math.max(26, e.label.length * 7.4 + 12);
                  const lh = 18;
                  return (
                    <g>
                      <rect x={e.labelX - lw / 2} y={e.labelY - lh / 2} width={lw} height={lh} rx={4} fill={TOKENS.paper} />
                      <text
                        x={e.labelX}
                        y={e.labelY}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize={12}
                        fill={TOKENS.coral}
                        fontFamily={FONT_HAND}
                      >
                        {e.label}
                      </text>
                    </g>
                  );
                })()
              : null}
          </g>
        ))}
        {L.nodes.map((n) => (
          <g key={n.id}>
            <Shape n={n} seed={seedFromId(action.id, n.id)} hot={highlightPart === n.id} />
            <text textAnchor="middle" fontSize={13} fill={TOKENS.ink} fontFamily={FONT_UI}>
              {n.lines.map((line, i) => (
                <tspan key={i} x={n.cx} y={n.cy - ((n.lines.length - 1) * 16) / 2 + i * 16 + 4.5}>
                  {line}
                </tspan>
              ))}
            </text>
          </g>
        ))}
      </svg>
    </figure>
  );
}
