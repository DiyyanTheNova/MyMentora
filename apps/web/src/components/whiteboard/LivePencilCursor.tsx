// ---- Path: apps/web/src/components/whiteboard/LivePencilCursor.tsx ----
"use client";
import { forwardRef } from "react";
import { TOKENS } from "@tutor/shared";

export type LivePencilCursorProps = {
  paused?: boolean | undefined;
};

/**
 * Tactile 60fps ref-driven pencil cursor mounted inside the active section card.
 * Exact nib tip sits at local (0, 0) with transformOrigin "0 0".
 * Mutated exclusively via DOM refs by PenChoreographer — zero React setState per frame.
 * Strictly respects MyMenota palette (marker yellow + ink + coral eraser — zero #F59E0B).
 */
export const LivePencilCursor = forwardRef<HTMLDivElement, LivePencilCursorProps>(
  function LivePencilCursor({ paused = false }, ref) {
    return (
      <div
        ref={ref}
        aria-hidden="true"
        data-capture-skip=""
        data-live-pencil=""
        className="no-print pointer-events-none absolute left-0 top-0"
        style={{
          zIndex: 22,
          opacity: 0,
          transformOrigin: "0 0",
          transform: "translate3d(0px, 0px, 0px)",
          willChange: "transform, opacity",
        }}
      >
        {/* Subtle contact ink dot directly at nib (0, 0) */}
        <span
          data-pen-dot=""
          style={{
            position: "absolute",
            left: -2.5,
            top: -2.5,
            width: 5,
            height: 5,
            borderRadius: "9999px",
            backgroundColor: TOKENS.ink,
            opacity: paused ? 0.35 : 0.85,
            transformOrigin: "center",
            willChange: "opacity, transform",
          }}
        />
        {/* Animated pen body (wrist tilt + pen-lift arc applied directly by PenChoreographer) */}
        <div
          data-pen-body=""
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: 36,
            height: 36,
            transformOrigin: "0 0",
            transform: "rotate(-35deg)",
            willChange: "transform",
          }}
        >
          <svg
            width="36"
            height="36"
            viewBox="0 0 36 36"
            fill="none"
            style={{
              position: "absolute",
              left: 0,
              top: -18,
              overflow: "visible",
              filter: "drop-shadow(0 2px 3px rgba(20, 23, 34, 0.18))",
            }}
          >
            {/* Graphite nib tip anchored at exact (0, 18) -> outer (0, 0) */}
            <polygon points="0,18 5.5,15.3 5.5,20.7" fill={TOKENS.ink} />
            {/* Sharpened wood cone */}
            <polygon
              points="4.8,15.7 11.5,13.4 11.5,22.6 4.8,20.3"
              fill="#EFE2C6"
              stroke={TOKENS.ink}
              strokeWidth="1.25"
              strokeLinejoin="round"
            />
            {/* Warm marker-yellow pencil shaft */}
            <rect
              x="11.5"
              y="13.4"
              width="20"
              height="9.2"
              rx="1"
              fill={TOKENS.marker}
              stroke={TOKENS.ink}
              strokeWidth="1.4"
            />
            {/* Center ridge line */}
            <line
              x1="11.5"
              y1="18"
              x2="31.5"
              y2="18"
              stroke={TOKENS.ink}
              strokeWidth="0.9"
              strokeOpacity="0.32"
            />
            {/* Warm ivory ferrule */}
            <rect
              x="31.5"
              y="13.4"
              width="3.2"
              height="9.2"
              fill={TOKENS.paper}
              stroke={TOKENS.ink}
              strokeWidth="1.2"
            />
            {/* Coral eraser cap */}
            <rect
              x="34.7"
              y="13.7"
              width="4.3"
              height="8.6"
              rx="2"
              fill={TOKENS.coral}
              stroke={TOKENS.ink}
              strokeWidth="1.2"
            />
          </svg>
        </div>
      </div>
    );
  },
);
