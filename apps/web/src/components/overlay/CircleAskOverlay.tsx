// ---- Path: apps/web/src/components/overlay/CircleAskOverlay.tsx ----
// Perfect-freehand coral ink with exactly 3 controls (Undo · Clear · Done). Drawing is enabled iff the machine is in
// CIRCLING_ANNOTATE (R-08). Strokes are stored in board-CONTENT coordinates so they survive scrolling and compose
// correctly onto the full-height PNG.
"use client";
import { TOKENS } from "@tutor/shared";
import { Check, Eraser, Undo2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import { strokeToPath, type StrokePoint } from "../../lib/overlay/stroke-path";
import { usePlayer } from "../player/PlayerProvider";

const ROOT_ID = "board-capture-root";

export function CircleAskOverlay() {
  const { ctx, circle, actions } = usePlayer();
  const { t } = useLocale();
  const active = ctx.state === "CIRCLING_ANNOTATE";
  const visible = active || circle.strokes.length > 0;
  const box = useRef<HTMLDivElement>(null);
  const drawing = useRef(false);
  const [origin, setOrigin] = useState({ x: 0, y: 0 });

  const measure = useCallback(() => {
    const root = document.getElementById(ROOT_ID);
    const b = box.current;
    if (!root || !b) return;
    const r = root.getBoundingClientRect();
    const o = b.getBoundingClientRect();
    const x = r.left - o.left;
    const y = r.top - o.top;
    setOrigin((cur) => (cur.x === x && cur.y === y ? cur : { x, y }));
  }, []);

  useEffect(() => {
    if (!visible) return;
    measure();
    const scroller = document.getElementById(ROOT_ID)?.parentElement ?? null;
    scroller?.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      scroller?.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [visible, measure]);

  const paths = useMemo(() => circle.strokes.map((s) => strokeToPath(s.points)), [circle.strokes]);

  const toContent = (e: PointerEvent<SVGSVGElement>): StrokePoint | null => {
    const root = document.getElementById(ROOT_ID);
    if (!root) return null;
    const r = root.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top, e.pressure > 0 ? e.pressure : 0.5];
  };

  if (!visible) return null;
  return (
    <div ref={box} className="pointer-events-none absolute inset-0 z-20">
      <svg
        className="absolute inset-0 h-full w-full"
        style={{ pointerEvents: active ? "auto" : "none", touchAction: "none", cursor: active ? "crosshair" : "default" }}
        aria-hidden
        onPointerDown={(e) => {
          if (!active) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          const pt = toContent(e);
          if (pt) circle.begin(pt);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const pt = toContent(e);
          if (pt) circle.extend(pt);
        }}
        onPointerUp={() => {
          drawing.current = false;
        }}
        onPointerCancel={() => {
          drawing.current = false;
        }}
        onWheel={(e) => document.getElementById(ROOT_ID)?.parentElement?.scrollBy({ top: e.deltaY })}
      >
        <g transform={`translate(${origin.x} ${origin.y})`}>
          {paths.map((d, i) => (d ? <path key={i} d={d} fill={TOKENS.coral} /> : null))}
        </g>
      </svg>

      {active && (
        <div
          data-capture-skip=""
          className="pointer-events-auto absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full p-1 shadow-lg"
          style={{ background: TOKENS.card, border: `1px solid ${TOKENS.border}` }}
        >
          <button type="button" onClick={circle.undo} disabled={circle.strokes.length === 0} className="flex h-11 items-center gap-1 rounded-full px-3 text-sm disabled:opacity-40" style={{ color: TOKENS.ink }}>
            <Undo2 aria-hidden size={16} />
            {t("pen.undo")}
          </button>
          <button type="button" onClick={circle.clear} disabled={circle.strokes.length === 0} className="flex h-11 items-center gap-1 rounded-full px-3 text-sm disabled:opacity-40" style={{ color: TOKENS.ink }}>
            <Eraser aria-hidden size={16} />
            {t("pen.clear")}
          </button>
          <button type="button" onClick={actions.closePen} className="flex h-11 items-center gap-1 rounded-full px-4 text-sm font-semibold" style={{ background: TOKENS.coral, color: "#FFFFFF" }}>
            <Check aria-hidden size={16} />
            {t("pen.done")}
          </button>
        </div>
      )}
      {active && (
        <p data-capture-skip="" className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full px-3 py-1 text-xs" style={{ background: TOKENS.marker, color: TOKENS.ink }}>
          {t("pen.hint")}
        </p>
      )}
    </div>
  );
}
