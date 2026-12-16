// ---- Path: apps/web/src/components/hero/FloatingDoodles.tsx ----
"use client";

// Seeded Rough.js doodles + Stitch hero callouts that gently levitate on GPU transform loops
// and are freely draggable across the viewport. Paths are built after mount so SSR hydration never mismatches.
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform, type MotionValue } from "framer-motion";
import { useEffect, useMemo, useState, type RefObject } from "react";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { doodlePaths, type DoodleKind, type RoughPath } from "@/lib/rough/draw";
import { seedFromId, seededRandom } from "@/lib/rough/seed";
import { HeroFractionDoodle } from "./HeroFractionDoodle";

type Spot = {
  id: string;
  kind: DoodleKind;
  left: number;
  top: number;
  size: number;
  depth: number;
};

const OUTER_SPOTS: readonly Spot[] = [
  { id: "d_star", kind: "star", left: 6, top: 76, size: 68, depth: 18 },
  { id: "d_triangle", kind: "triangle", left: 87, top: 72, size: 74, depth: 20 },
  { id: "d_spiral", kind: "spiral", left: 16, top: 8, size: 58, depth: 16 },
  { id: "d_plus", kind: "plus", left: 91, top: 20, size: 52, depth: 22 },
];

type DoodleSpec = Spot & {
  paths: RoughPath[];
  dx: number[];
  dy: number[];
  rot: number[];
  dur: number;
};

function buildSpec(spot: Spot): DoodleSpec {
  const seed = seedFromId(spot.id);
  const rand = seededRandom(seed);
  const pick = (min: number, max: number) => min + rand() * (max - min);
  const r0 = pick(-14, 14);

  return {
    ...spot,
    paths: doodlePaths(spot.kind, seed),
    dx: [0, pick(-12, 12), pick(-12, 12), pick(-12, 12), 0],
    dy: [0, pick(-10, 10), pick(-10, 10), pick(-10, 10), 0],
    rot: [r0, r0 + pick(-14, 14), r0 + pick(-14, 14), r0 + pick(-14, 14), r0],
    dur: pick(14, 22),
  };
}

const SPRING = { stiffness: 60, damping: 20, mass: 0.6 } as const;

function RoughDoodle({
  spec,
  sx,
  sy,
  animated,
  viewportRef,
}: {
  spec: DoodleSpec;
  sx: MotionValue<number>;
  sy: MotionValue<number>;
  animated: boolean;
  viewportRef: RefObject<HTMLDivElement | null>;
}) {
  const px = useTransform(sx, (v) => v * spec.depth);
  const py = useTransform(sy, (v) => v * spec.depth);

  return (
    <motion.div
      drag={animated}
      dragConstraints={viewportRef}
      dragElastic={0.18}
      dragTransition={{ bounceStiffness: 220, bounceDamping: 22 }}
      whileDrag={{ scale: 1.05, cursor: "grabbing" }}
      className="pointer-events-auto absolute hidden cursor-grab touch-none select-none will-change-transform md:block"
      style={{ left: `${spec.left}%`, top: `${spec.top}%`, x: px, y: py }}
    >
      <motion.div
        className="will-change-transform"
        initial={{ opacity: 0 }}
        animate={
          animated
            ? { opacity: 0.65, x: spec.dx, y: spec.dy, rotate: spec.rot }
            : { opacity: 0.65, rotate: spec.rot[0] ?? 0 }
        }
        transition={
          animated
            ? {
                opacity: { duration: 0.6 },
                x: { duration: spec.dur, repeat: Infinity, ease: "easeInOut" },
                y: { duration: spec.dur * 1.15, repeat: Infinity, ease: "easeInOut" },
                rotate: { duration: spec.dur * 0.9, repeat: Infinity, ease: "easeInOut" },
              }
            : { opacity: { duration: 0.35 } }
        }
      >
        <svg width={spec.size} height={spec.size} viewBox="0 0 100 100" fill="none" focusable="false">
          {spec.paths.map((p, i) => (
            <path
              key={i}
              d={p.d}
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
              fill={p.fill}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </svg>
      </motion.div>
    </motion.div>
  );
}

/** Stitch callout doodles (4 signature callouts inside hero stage + 4 subtle outer Rough.js doodles). */
export function FloatingDoodles({ viewportRef }: { viewportRef: RefObject<HTMLDivElement | null> }) {
  const { t } = useLocale();
  const reduce = useReducedMotion();
  const [mounted, setMounted] = useState(false);
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const sx = useSpring(mx, SPRING);
  const sy = useSpring(my, SPRING);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (reduce) return;
    const onMove = (e: PointerEvent) => {
      mx.set((e.clientX / window.innerWidth - 0.5) * 2);
      my.set((e.clientY / window.innerHeight - 0.5) * 2);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, [reduce, mx, my]);

  const specs = useMemo(() => (mounted ? OUTER_SPOTS.map(buildSpec) : []), [mounted]);
  const animated = mounted && !reduce;

  return (
    <>
      {/* Outer margin Rough.js doodles (fixed to viewport) */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
        {specs.map((spec) => (
          <RoughDoodle
            key={spec.id}
            spec={spec}
            sx={sx}
            sy={sy}
            animated={animated}
            viewportRef={viewportRef}
          />
        ))}
      </div>

      {/* Stitch Callout 1 (Top-Left): Rough.js Coral Fraction Circle */}
      <HeroFractionDoodle viewportRef={viewportRef} />

      {/* Stitch Callout 2 (Bottom-Left): Tilted Cream Note Card */}
      <motion.article
        drag={animated}
        dragConstraints={viewportRef}
        dragElastic={0.18}
        dragTransition={{ bounceStiffness: 220, bounceDamping: 22 }}
        whileDrag={{ scale: 1.05, cursor: "grabbing" }}
        className="gpu-levitate-alt absolute -left-2 top-52 z-20 hidden max-w-[230px] -rotate-3 cursor-grab touch-none select-none rounded-xl border border-[#E8A89A]/60 bg-[#FFF8F4] px-6 py-2 shadow-md md:block lg:left-0"
      >
        <p className="font-hand text-[22px] font-semibold leading-snug text-[#C93D22]">
          {t("landing.doodle.noteLine1")}
          <br />
          {t("landing.doodle.noteLine2")}
        </p>
      </motion.article>

      {/* Stitch Callout 3 (Top-Right): Math Stack */}
      <motion.div
        drag={animated}
        dragConstraints={viewportRef}
        dragElastic={0.18}
        dragTransition={{ bounceStiffness: 220, bounceDamping: 22 }}
        whileDrag={{ scale: 1.05, cursor: "grabbing" }}
        className="gpu-levitate-alt absolute right-2 top-2 z-20 hidden cursor-grab touch-none select-none flex-col items-center gap-1 md:flex lg:right-8"
      >
        <span className="font-hand text-[28px] font-bold leading-8 tracking-wide text-[#1E3A7A]">
          x + 5 = 12
        </span>
        <span className="font-hand text-[28px] font-bold leading-8 text-[#1A7A50]">x = 7</span>
        <span className="font-hand text-[18px] font-semibold leading-[22px] text-[#1A7A50]">
          {t("landing.doodle.mathGotIt")}
        </span>
      </motion.div>

      {/* Stitch Callout 4 (Bottom-Right): Dashed Blue Height Marker + Glowing Slider Dot */}
      <motion.div
        drag={animated}
        dragConstraints={viewportRef}
        dragElastic={0.18}
        dragTransition={{ bounceStiffness: 220, bounceDamping: 22 }}
        whileDrag={{ scale: 1.05, cursor: "grabbing" }}
        aria-hidden="true"
        className="gpu-levitate absolute right-8 top-[200px] z-20 hidden cursor-grab touch-none select-none items-center gap-2 md:flex lg:right-16"
      >
        <div className="relative flex h-24 flex-col items-center justify-center">
          <div className="h-full border-l-2 border-dashed border-[#2563EB]" />
          <span className="absolute top-[58%] h-3.5 w-3.5 rounded-full bg-[#2563EB] shadow-sm ring-4 ring-[#2563EB]/25" />
        </div>
        <span className="mt-3 font-hand text-[22px] font-semibold leading-[26px] text-[#2563EB]">h</span>
      </motion.div>
    </>
  );
}
