// ---- Path: apps/web/src/components/ripple/WaterRippleProvider.tsx ----
"use client";

// R-13: purely visual. pointer-events none, <= 650 ms, transform + opacity only, no blur,
// disabled under prefers-reduced-motion. Never gates audio, transitions or snapshots.
import { motion, useReducedMotion } from "framer-motion";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

export type RippleReason = "page_load" | "lesson_start" | "slide_transition";
export type RippleTrigger = { x?: number; y?: number; reason: RippleReason };

type RippleContextValue = { trigger: (t: RippleTrigger) => void };

const noop: RippleContextValue = { trigger: () => undefined };
const RippleContext = createContext<RippleContextValue>(noop);

export function useRipple(): RippleContextValue {
  return useContext(RippleContext);
}

type RippleWave = {
  id: number;
  x: number;
  y: number;
  scale: number;
  reason: RippleReason;
};

const BASE = 120; // px: base ring diameter scaled with GPU transform
const DROPLET_SIZE = 26;
const MAX_CONCURRENT = 3;

const RING_SPECS = [
  {
    key: "core",
    delay: 0,
    duration: 0.56,
    initialScale: 0.08,
    scaleFactor: 0.85,
    borderColor: "#D97757",
    borderWidth: 2.5,
    initialOpacity: 0.92,
    background:
      "radial-gradient(circle closest-side, rgba(217, 119, 87, 0.16) 0%, rgba(217, 119, 87, 0.24) 64%, rgba(217, 119, 87, 0) 100%)",
  },
  {
    key: "mid",
    delay: 0.06,
    duration: 0.6,
    initialScale: 0.06,
    scaleFactor: 1.0,
    borderColor: "#E88B66",
    borderWidth: 2,
    initialOpacity: 0.78,
    background:
      "radial-gradient(circle closest-side, transparent 62%, rgba(232, 139, 102, 0.28) 78%, rgba(232, 139, 102, 0) 94%)",
  },
  {
    key: "halo",
    delay: 0.11,
    duration: 0.54,
    initialScale: 0.05,
    scaleFactor: 1.12,
    borderColor: "#F4B092",
    borderWidth: 1.5,
    initialOpacity: 0.65,
    background:
      "radial-gradient(circle closest-side, transparent 68%, rgba(244, 176, 146, 0.26) 82%, rgba(250, 247, 242, 0) 98%)",
  },
] as const;

export function WaterRippleProvider({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  const [ripples, setRipples] = useState<RippleWave[]>([]);
  const nextId = useRef(1);
  const firedInitial = useRef(false);

  const trigger = useCallback(
    (tr: RippleTrigger) => {
      if (reduce) return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const x = tr.x ?? w / 2;
      const y = tr.y ?? (tr.reason === "page_load" ? h * 0.42 : h / 2);
      const far = Math.max(
        Math.hypot(x, y),
        Math.hypot(w - x, y),
        Math.hypot(x, h - y),
        Math.hypot(w - x, h - y),
      );
      const scale = ((far * 2) / BASE) * 1.08;
      const id = nextId.current;
      nextId.current += 1;
      setRipples((prev) => [...prev.slice(-(MAX_CONCURRENT - 1)), { id, x, y, scale, reason: tr.reason }]);
    },
    [reduce],
  );

  // Fire automatically on every initial page load / browser refresh.
  useEffect(() => {
    if (firedInitial.current) return;
    firedInitial.current = true;
    trigger({ reason: "page_load" });
  }, [trigger]);

  const remove = useCallback((id: number) => {
    setRipples((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const value = useMemo<RippleContextValue>(() => ({ trigger }), [trigger]);

  return (
    <RippleContext.Provider value={value}>
      {children}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
        {!reduce &&
          ripples.map((r) => (
            <div key={r.id} className="pointer-events-none absolute inset-0">
              {/* Central terracotta droplet pulse */}
              <motion.div
                className="absolute rounded-full will-change-transform"
                style={{
                  left: r.x - DROPLET_SIZE / 2,
                  top: r.y - DROPLET_SIZE / 2,
                  width: DROPLET_SIZE,
                  height: DROPLET_SIZE,
                  background: "radial-gradient(circle, #D97757 0%, #E88B66 55%, rgba(244, 176, 146, 0) 100%)",
                }}
                initial={{ scale: 0.35, opacity: 0.9 }}
                animate={{ scale: 2.2, opacity: 0 }}
                transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
              />

              {/* 3 staggered concentric terracotta-orange ripple rings */}
              {RING_SPECS.map((ring) => (
                <motion.div
                  key={ring.key}
                  className="absolute rounded-full will-change-transform"
                  style={{
                    left: r.x - BASE / 2,
                    top: r.y - BASE / 2,
                    width: BASE,
                    height: BASE,
                    borderStyle: "solid",
                    borderWidth: ring.borderWidth,
                    borderColor: ring.borderColor,
                    background: ring.background,
                  }}
                  initial={{ scale: ring.initialScale, opacity: ring.initialOpacity }}
                  animate={{ scale: r.scale * ring.scaleFactor, opacity: 0 }}
                  transition={{
                    duration: ring.duration,
                    delay: ring.delay,
                    ease: [0.16, 0.68, 0.32, 1],
                  }}
                  onAnimationComplete={ring.key === "halo" ? () => remove(r.id) : undefined}
                />
              ))}
            </div>
          ))}
      </div>
    </RippleContext.Provider>
  );
}
