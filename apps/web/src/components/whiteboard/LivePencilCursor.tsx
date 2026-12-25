// ---- Path: apps/web/src/components/whiteboard/LivePencilCursor.tsx ----
"use client";
import { TOKENS } from "@tutor/shared";

export type LivePencilCursorProps = {
  /** Local unscaled X coordinate of the pencil tip inside the active section container. */
  x: number;
  /** Local unscaled Y coordinate of the pencil tip inside the active section container. */
  y: number;
  visible: boolean;
  paused?: boolean;
};

/**
 * Lightweight GPU-transformed SVG pencil overlay whose graphite tip sits exactly at (x, y).
 * Strictly respects MyMenota palette (marker yellow + ink + coral eraser — zero #F59E0B).
 */
export function LivePencilCursor({ x, y, visible, paused = false }: LivePencilCursorProps) {
  if (!visible) return null;

  return (
    <div
      aria-hidden="true"
      data-capture-skip=""
      className="no-print pointer-events-none absolute left-0 top-0 z-30"
      style={{
        transform: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`,
        willChange: "transform",
        opacity: paused ? 0.72 : 1,
      }}
    >
      <svg
        width="34"
        height="34"
        viewBox="0 0 34 34"
        fill="none"
        style={{
          transform: "translate(-2px, -31px)",
          filter: "drop-shadow(0 2px 3px rgba(20, 23, 34, 0.18))",
          overflow: "visible",
        }}
      >
        {/* Tip contact dot */}
        <circle cx="2" cy="31" r={paused ? 2 : 2.6} fill={TOKENS.ink} opacity={paused ? 0.45 : 0.85} />
        {/* Rotated hand-drawn pencil body with tip anchored at (2, 31) */}
        <g transform="translate(2, 31) rotate(-42)">
          {/* Graphite point */}
          <polygon points="0,0 5,-2.6 5,2.6" fill={TOKENS.ink} />
          {/* Sharpened wood cone */}
          <polygon points="4,-2.1 10,-4.4 10,4.4 4,2.1" fill="#F3E2C7" stroke={TOKENS.ink} strokeWidth="1.2" strokeLinejoin="round" />
          {/* Pencil shaft */}
          <rect x="10" y="-4.4" width="21" height="8.8" rx="1" fill={TOKENS.marker} stroke={TOKENS.ink} strokeWidth="1.4" />
          {/* Center ridge line */}
          <line x1="10" y1="0" x2="31" y2="0" stroke={TOKENS.ink} strokeWidth="0.9" strokeOpacity="0.35" />
          {/* Ferrule */}
          <rect x="31" y="-4.4" width="3.5" height="8.8" fill={TOKENS.paper} stroke={TOKENS.ink} strokeWidth="1.2" />
          {/* Coral eraser cap */}
          <rect x="34.5" y="-4.2" width="4.5" height="8.4" rx="2" fill={TOKENS.coral} stroke={TOKENS.ink} strokeWidth="1.2" />
        </g>
      </svg>
    </div>
  );
}
