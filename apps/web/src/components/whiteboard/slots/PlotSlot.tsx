// ---- Path: apps/web/src/components/whiteboard/slots/PlotSlot.tsx ----
"use client";
import { useId } from "react";
import { TOKENS } from "@tutor/shared";
import type { PlotAction } from "../../../lib/layout/plot-config";
import { buildPlot } from "../../../lib/layout/plot-config";
import { inkColor } from "../../../lib/layout/ink";
import { roughLine } from "../../../lib/rough/draw";
import { seedFromId } from "../../../lib/rough/seed";
import { FONT_HAND, FONT_UI } from "../../../lib/board-style";
import { useLocale } from "../../../lib/i18n/LocaleProvider";

export function PlotSlot({ action, width }: { action: PlotAction; width: number }) {
  const { t } = useLocale();
  const uid = useId().replace(/:/g, "");
  const L = buildPlot(action, width);
  const clipId = `plot-clip-${uid}`;
  const seed = seedFromId(action.id, "axes");
  const { plot } = L;
  return (
    <figure style={{ margin: 0 }}>
      {action.title ? (
        <figcaption className="mb-1 text-sm font-semibold" style={{ fontFamily: FONT_UI, color: TOKENS.ink }}>
          {action.title}
        </figcaption>
      ) : null}
      {L.curves.length === 0 ? (
        <p className="text-sm" style={{ color: TOKENS.inkMuted }}>
          {t("plot.invalid")}
        </p>
      ) : (
        <svg
          viewBox={`0 0 ${L.width} ${L.height}`}
          role="img"
          aria-label={action.title ?? action.functions.map((f) => f.label ?? f.expr).join(", ")}
          style={{ width: "100%", height: "auto", maxWidth: L.width, display: "block" }}
        >
          <defs>
            <clipPath id={clipId}>
              <rect x={plot.left} y={plot.top} width={plot.width} height={plot.height} />
            </clipPath>
          </defs>
          {action.show_grid
            ? [
                ...L.xTicks.map((t) => (
                  <line key={`gx${t.value}`} x1={t.px} y1={plot.top} x2={t.px} y2={plot.top + plot.height} stroke={TOKENS.border} strokeWidth={1} />
                )),
                ...L.yTicks.map((t) => (
                  <line key={`gy${t.value}`} x1={plot.left} y1={t.px} x2={plot.left + plot.width} y2={t.px} stroke={TOKENS.border} strokeWidth={1} />
                )),
              ]
            : null}
          {L.axisXAt !== null ? (
            <path d={roughLine(seed, plot.left, L.axisXAt, plot.left + plot.width, L.axisXAt)} fill="none" stroke={TOKENS.ink} strokeWidth={1.5} />
          ) : null}
          {L.axisYAt !== null ? (
            <path d={roughLine(seed + 1, L.axisYAt, plot.top + plot.height, L.axisYAt, plot.top)} fill="none" stroke={TOKENS.ink} strokeWidth={1.5} />
          ) : null}
          {L.xTicks.map((t) => (
            <text key={`tx${t.value}`} x={t.px} y={plot.top + plot.height + 16} textAnchor="middle" fontSize={11} fill={TOKENS.inkMuted} fontFamily={FONT_UI}>
              {t.label}
            </text>
          ))}
          {L.yTicks.map((t) => (
            <text key={`ty${t.value}`} x={plot.left - 6} y={t.px + 4} textAnchor="end" fontSize={11} fill={TOKENS.inkMuted} fontFamily={FONT_UI}>
              {t.label}
            </text>
          ))}
          <g clipPath={`url(#${clipId})`}>
            {L.curves.map((c) => (
              <path key={c.key} d={c.d} fill="none" stroke={inkColor(c.ink)} strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />
            ))}
          </g>
          {L.points.map((p) => (
            <g key={p.key}>
              <circle cx={p.x} cy={p.y} r={4} fill={TOKENS.card} stroke={TOKENS.ink} strokeWidth={1.5} />
              {p.label ? (
                <text x={p.x + 7} y={p.y - 7} fontSize={13} fill={TOKENS.ink} fontFamily={FONT_HAND}>
                  {p.label}
                </text>
              ) : null}
            </g>
          ))}
          {L.curves.map((c) =>
            c.label ? (
              <text key={`${c.key}_l`} x={c.labelX} y={c.labelY} textAnchor="end" fontSize={13} fill={inkColor(c.ink)} fontFamily={FONT_HAND}>
                {c.label}
              </text>
            ) : null,
          )}
        </svg>
      )}
    </figure>
  );
}
