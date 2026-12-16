// ---- Path: apps/web/src/components/whiteboard/slots/FractionModelSlot.tsx ----
import { TOKENS } from "@tutor/shared";
import type { FractionAction } from "../../../lib/layout/fraction-layout";
import { layoutFractionModels } from "../../../lib/layout/fraction-layout";
import { inkColor } from "../../../lib/layout/ink";
import { roughEllipse, roughRect } from "../../../lib/rough/draw";
import { seedFromId } from "../../../lib/rough/seed";
import { FONT_HAND, FONT_UI } from "../../../lib/board-style";

export function FractionModelSlot({ action, width, highlightPart }: { action: FractionAction; width: number; highlightPart?: string }) {
  const L = layoutFractionModels(action, width);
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
        aria-label={L.models.map((m) => m.fracLabel).join(", ")}
        style={{ width: "100%", height: "auto", maxWidth: L.width, display: "block", margin: "0 auto" }}
      >
        {L.models.map((m) => {
          const color = inkColor(m.ink);
          const seed = seedFromId(action.id, m.id);
          return (
            <g key={m.id}>
              {highlightPart === m.id ? (
                m.rect ? (
                  <rect x={m.rect.x - 6} y={m.rect.y - 6} width={m.rect.w + 12} height={m.rect.h + 12} rx={8} fill={TOKENS.marker} opacity={0.7} />
                ) : (
                  <circle cx={m.cx} cy={m.cy} r={m.r + 8} fill={TOKENS.marker} opacity={0.7} />
                )
              ) : null}
              {m.fullCircle ? (
                <circle cx={m.cx} cy={m.cy} r={m.r} fill={m.slices[0]?.filled ? color : TOKENS.card} fillOpacity={m.slices[0]?.filled ? 0.55 : 1} />
              ) : (
                m.slices.map((s, i) => <path key={i} d={s.d} fill={s.filled ? color : TOKENS.card} fillOpacity={s.filled ? 0.55 : 1} />)
              )}
              {m.solid.map((l, i) => (
                <line key={`s${i}`} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke={TOKENS.ink} strokeWidth={1.5} />
              ))}
              {m.dashed.map((l, i) => (
                <line key={`d${i}`} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke={TOKENS.ink} strokeWidth={1.25} strokeDasharray="4 3" />
              ))}
              <path
                d={m.rect ? roughRect(seed, m.rect.x, m.rect.y, m.rect.w, m.rect.h) : roughEllipse(seed, m.cx, m.cy, m.r * 2, m.r * 2)}
                fill="none"
                stroke={TOKENS.ink}
                strokeWidth={1.75}
              />
              <text x={m.fracX} y={m.fracY} textAnchor="middle" fontSize={16} fontWeight={700} fill={color} fontFamily={FONT_UI}>
                {m.fracLabel}
              </text>
              {m.label ? (
                <text x={m.fracX} y={m.labelY} textAnchor="middle" fontSize={14} fill={TOKENS.inkMuted} fontFamily={FONT_HAND}>
                  {m.label}
                </text>
              ) : null}
            </g>
          );
        })}
        {L.symbols.map((s) => (
          <text key={s.key} x={s.x} y={s.y} textAnchor="middle" fontSize={26} fontWeight={600} fill={TOKENS.ink} fontFamily={FONT_UI}>
            {s.text}
          </text>
        ))}
      </svg>
    </figure>
  );
}
