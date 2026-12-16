// ---- Path: apps/web/src/components/hero/BendingGridCanvas.tsx ----
"use client";

import { useReducedMotion } from "framer-motion";
import { useEffect, useRef } from "react";
import { seedFromId, seededRandom } from "@/lib/rough/seed";

const GRID_SPACING = 22;
const DOT_RADIUS = 1.15;
const DOT_COLOR = "rgba(200, 191, 168, 0.45)";
const BEND_RADIUS = 150;
const BEND_STRENGTH = 18;
const SPRING_K = 0.14;
const DAMPING = 0.78;
const PARTICLE_COUNT = 36;

const PARTICLE_COLORS = [
  "rgba(20, 23, 34, 0.20)", // warm charcoal
  "rgba(217, 119, 87, 0.35)", // Claude terracotta
  "rgba(30, 142, 90, 0.25)", // emerald
] as const;

type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  baseVx: number;
  baseVy: number;
  r: number;
  color: string;
};

function createParticles(width: number, height: number): Particle[] {
  const rand = seededRandom(seedFromId("mymentora_bending_particles_v1"));
  const out: Particle[] = [];
  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const angle = rand() * Math.PI * 2;
    const speed = 0.12 + rand() * 0.22;
    const baseVx = Math.cos(angle) * speed;
    const baseVy = Math.sin(angle) * speed;
    const color = PARTICLE_COLORS[i % PARTICLE_COLORS.length] ?? PARTICLE_COLORS[0];
    out.push({
      x: rand() * Math.max(1, width),
      y: rand() * Math.max(1, height),
      vx: baseVx,
      vy: baseVy,
      baseVx,
      baseVy,
      r: 1.5 + rand() * 1.5,
      color,
    });
  }
  return out;
}

export function BendingGridCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const coarseQuery = window.matchMedia("(pointer: coarse)");
    const isStaticMode = Boolean(reduceMotion) || coarseQuery.matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    let cols = 0;
    let rows = 0;
    let ox = new Float32Array(0);
    let oy = new Float32Array(0);
    let vx = new Float32Array(0);
    let vy = new Float32Array(0);
    let particles: Particle[] = [];

    const pointer = { x: -9999, y: -9999, active: false };
    let rafId: number | null = null;

    const rebuildGrid = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      cols = Math.ceil(width / GRID_SPACING) + 2;
      rows = Math.ceil(height / GRID_SPACING) + 2;
      const total = cols * rows;
      ox = new Float32Array(total);
      oy = new Float32Array(total);
      vx = new Float32Array(total);
      vy = new Float32Array(total);
      particles = createParticles(width, height);
    };

    const drawStatic = () => {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = DOT_COLOR;
      for (let r = 0; r < rows; r += 1) {
        const gy = r * GRID_SPACING;
        for (let c = 0; c < cols; c += 1) {
          const gx = c * GRID_SPACING;
          ctx.beginPath();
          ctx.arc(gx, gy, DOT_RADIUS, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    const tick = () => {
      rafId = null;
      if (document.hidden) return;

      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = DOT_COLOR;

      const px = pointer.x;
      const py = pointer.y;
      const active = pointer.active;
      const radSq = BEND_RADIUS * BEND_RADIUS;

      for (let r = 0; r < rows; r += 1) {
        const gy = r * GRID_SPACING;
        const rowOffset = r * cols;
        for (let c = 0; c < cols; c += 1) {
          const idx = rowOffset + c;
          const gx = c * GRID_SPACING;

          let tx = 0;
          let ty = 0;
          if (active) {
            const dx = gx - px;
            const dy = gy - py;
            const distSq = dx * dx + dy * dy;
            if (distSq < radSq && distSq > 0.01) {
              const dist = Math.sqrt(distSq);
              const falloff = 1 - dist / BEND_RADIUS;
              const push = falloff * falloff * BEND_STRENGTH;
              tx = (dx / dist) * push;
              ty = (dy / dist) * push;
            }
          }

          const curOx = ox[idx] ?? 0;
          const curOy = oy[idx] ?? 0;
          if (tx !== 0 || ty !== 0 || curOx !== 0 || curOy !== 0 || (vx[idx] ?? 0) !== 0 || (vy[idx] ?? 0) !== 0) {
            const nvx = ((vx[idx] ?? 0) + (tx - curOx) * SPRING_K) * DAMPING;
            const nvy = ((vy[idx] ?? 0) + (ty - curOy) * SPRING_K) * DAMPING;
            const nox = curOx + nvx;
            const noy = curOy + nvy;

            if (
              tx === 0 &&
              ty === 0 &&
              Math.abs(nox) < 0.03 &&
              Math.abs(noy) < 0.03 &&
              Math.abs(nvx) < 0.03 &&
              Math.abs(nvy) < 0.03
            ) {
              ox[idx] = 0;
              oy[idx] = 0;
              vx[idx] = 0;
              vy[idx] = 0;
            } else {
              ox[idx] = nox;
              oy[idx] = noy;
              vx[idx] = nvx;
              vy[idx] = nvy;
            }
          }

          ctx.beginPath();
          ctx.arc(gx + (ox[idx] ?? 0), gy + (oy[idx] ?? 0), DOT_RADIUS, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Floating particles with gentle cursor swirl
      for (const p of particles) {
        if (active) {
          const dx = p.x - px;
          const dy = p.y - py;
          const distSq = dx * dx + dy * dy;
          if (distSq < radSq && distSq > 1) {
            const dist = Math.sqrt(distSq);
            const falloff = 1 - dist / BEND_RADIUS;
            // Subtle radial push + tangential swirl
            p.vx += ((dx / dist) * 0.045 + (-dy / dist) * 0.06) * falloff;
            p.vy += ((dy / dist) * 0.045 + (dx / dist) * 0.06) * falloff;
          }
        }

        // Gently relax velocity back to baseline drift
        p.vx += (p.baseVx - p.vx) * 0.03;
        p.vy += (p.baseVy - p.vy) * 0.03;

        p.x += p.vx;
        p.y += p.vy;

        if (p.x < -8) p.x = width + 8;
        else if (p.x > width + 8) p.x = -8;
        if (p.y < -8) p.y = height + 8;
        else if (p.y > height + 8) p.y = -8;

        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (isStaticMode) {
        drawStatic();
        return;
      }
      if (rafId === null && !document.hidden) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const onResize = () => {
      rebuildGrid();
      if (isStaticMode) drawStatic();
    };

    const onPointerMove = (e: PointerEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
    };

    const onPointerLeave = () => {
      pointer.active = false;
    };

    const onVisibilityChange = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };

    rebuildGrid();
    startLoop();

    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    if (!isStaticMode) {
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      window.addEventListener("pointerleave", onPointerLeave, { passive: true });
    }

    return () => {
      stopLoop();
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerleave", onPointerLeave);
    };
  }, [reduceMotion]);

  return <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 h-full w-full" />;
}
