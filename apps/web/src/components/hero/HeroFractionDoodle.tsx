// ---- Path: apps/web/src/components/hero/HeroFractionDoodle.tsx ----
"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState, type RefObject } from "react";
import rough from "roughjs";
import { useLocale } from "@/lib/i18n/LocaleProvider";

const QUARTERS: ReadonlyArray<readonly [number, number]> = [
  [-Math.PI / 2, 0],
  [0, Math.PI / 2],
  [Math.PI / 2, Math.PI],
  [Math.PI, Math.PI * 1.5],
];

export function HeroFractionDoodle({ viewportRef }: { viewportRef?: RefObject<HTMLDivElement | null> }) {
  const { t } = useLocale();
  const reduce = useReducedMotion();
  const [quarters, setQuarters] = useState(4);
  const [mounted, setMounted] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggedRef = useRef(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    const rc = rough.svg(svg);
    const cx = 44;
    const cy = 44;
    const r = 35;

    svg.appendChild(
      rc.circle(cx, cy, r * 2, {
        stroke: "#E0563B",
        strokeWidth: 2,
        fill: "#FBF8F1",
        fillStyle: "solid",
        roughness: 1.4,
        seed: 42,
      }),
    );

    for (let i = 0; i < quarters; i += 1) {
      const pair = QUARTERS[i];
      if (!pair) continue;
      const [a1, a2] = pair;
      const x1 = cx + r * Math.cos(a1);
      const y1 = cy + r * Math.sin(a1);
      const x2 = cx + r * Math.cos(a2);
      const y2 = cy + r * Math.sin(a2);
      const d = `M ${cx} ${cy} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`;
      svg.appendChild(
        rc.path(d, {
          stroke: "none",
          fill: "rgba(224, 86, 59, 0.22)",
          fillStyle: "hachure",
          hachureGap: 4,
          roughness: 1.1,
          seed: 42 + i + 1,
        }),
      );
    }

    svg.appendChild(
      rc.line(cx, cy - r, cx, cy + r, {
        stroke: "#E0563B",
        strokeWidth: 1.7,
        roughness: 1.3,
        seed: 51,
      }),
    );
    svg.appendChild(
      rc.line(cx - r, cy, cx + r, cy, {
        stroke: "#E0563B",
        strokeWidth: 1.7,
        roughness: 1.3,
        seed: 52,
      }),
    );
  }, [quarters]);

  const animated = mounted && !reduce;

  return (
    <motion.div
      drag={animated}
      {...(viewportRef ? { dragConstraints: viewportRef } : {})}
      dragElastic={0.18}
      dragTransition={{ bounceStiffness: 220, bounceDamping: 22 }}
      whileDrag={{ scale: 1.05, cursor: "grabbing" }}
      onDragStart={() => {
        draggedRef.current = true;
      }}
      onDragEnd={() => {
        setTimeout(() => {
          draggedRef.current = false;
        }, 120);
      }}
      className="gpu-levitate absolute -top-2 left-2 z-20 hidden cursor-grab touch-none select-none flex-col items-center gap-1 md:flex lg:left-6"
    >
      <span
        role="status"
        className="inline-flex items-center justify-center rounded-lg bg-[#B93F27] px-2 py-1 text-white shadow-sm"
      >
        <span className="text-xs font-semibold tabular-nums">{quarters}/4</span>
      </span>

      <button
        type="button"
        onClick={() => {
          if (!draggedRef.current) setQuarters((q) => (q === 1 ? 4 : q - 1));
        }}
        aria-label="Interactive fraction circle, tap to cycle quarters"
        className="group cursor-pointer rounded-full p-1 transition-transform duration-150 hover:scale-105 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B93F27]"
      >
        <svg
          ref={svgRef}
          width="88"
          height="88"
          viewBox="0 0 88 88"
          className="overflow-visible drop-shadow-sm"
          aria-hidden="true"
        >
          <circle cx="44" cy="44" r="36" fill="#FFEDE9" stroke="#E0563B" strokeWidth="2" />
          <line x1="44" y1="8" x2="44" y2="80" stroke="#E0563B" strokeWidth="1.8" />
          <line x1="8" y1="44" x2="80" y2="44" stroke="#E0563B" strokeWidth="1.8" />
        </svg>
      </button>

      <span className="-mt-1 font-hand text-[22px] font-semibold leading-[26px] text-[#C93D22]">
        {t("landing.doodle.tapMe")}
      </span>
    </motion.div>
  );
}
