// ---- Path: apps/web/src/lib/rough/draw.ts ----
// Rough.js generator -> plain SVG path data. Same (kind, seed) always gives the same drawing (D8).
import { TOKENS } from "@tutor/shared";
import rough from "roughjs";
import type { Drawable, Options } from "roughjs/bin/core";

const generator = rough.generator();

export type RoughPath = { d: string; stroke: string; strokeWidth: number; fill: string };

export const DOODLE_KINDS = [
  "circle",
  "triangle",
  "square",
  "star",
  "squiggle",
  "arrow",
  "plus",
  "spiral",
  "hexagon",
  "rightAngle",
] as const;
export type DoodleKind = (typeof DOODLE_KINDS)[number];

type Pt = [number, number];

function toPaths(drawables: Drawable[]): RoughPath[] {
  return drawables.flatMap((dr) =>
    generator.toPaths(dr).map((p) => ({
      d: p.d,
      stroke: p.stroke,
      strokeWidth: p.strokeWidth,
      fill: p.fill ?? "none",
    })),
  );
}

/** Everything is drawn inside a 100 x 100 box. */
export function doodlePaths(kind: DoodleKind, seed: number): RoughPath[] {
  const base = (stroke: string, extra: Options = {}): Options => ({
    seed,
    roughness: 1.5,
    strokeWidth: 2.6,
    stroke,
    ...extra,
  });

  switch (kind) {
    case "circle":
      return toPaths([generator.circle(50, 50, 72, base(TOKENS.coral))]);

    case "triangle": {
      const pts: Pt[] = [[50, 12], [90, 84], [10, 84]];
      return toPaths([generator.polygon(pts, base(TOKENS.emerald))]);
    }

    case "square":
      return toPaths([generator.rectangle(16, 16, 68, 68, base(TOKENS.ink))]);

    case "star": {
      const pts: Pt[] = Array.from({ length: 10 }, (_, i) => {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 === 0 ? 44 : 19;
        return [50 + r * Math.cos(a), 50 + r * Math.sin(a)] as Pt;
      });
      return toPaths([
        generator.polygon(pts, base(TOKENS.ink, { fill: TOKENS.marker, fillStyle: "hachure", hachureGap: 6, fillWeight: 2.2 })),
      ]);
    }

    case "squiggle": {
      const pts: Pt[] = [[4, 62], [24, 30], [44, 70], [64, 30], [84, 66], [96, 40]];
      return toPaths([generator.curve(pts, base(TOKENS.ink))]);
    }

    case "arrow":
      return toPaths([
        generator.line(10, 82, 86, 20, base(TOKENS.coral)),
        generator.linearPath([[60, 16], [88, 18], [78, 44]], base(TOKENS.coral, { seed: seed + 1 })),
      ]);

    case "plus":
      return toPaths([
        generator.line(50, 14, 50, 86, base(TOKENS.emerald)),
        generator.line(14, 50, 86, 50, base(TOKENS.emerald, { seed: seed + 1 })),
      ]);

    case "spiral": {
      const pts: Pt[] = Array.from({ length: 30 }, (_, i) => {
        const t = (i / 29) * Math.PI * 3.2;
        const r = 3 + t * 4.2;
        return [50 + r * Math.cos(t), 50 + r * Math.sin(t)] as Pt;
      });
      return toPaths([generator.curve(pts, base(TOKENS.coral))]);
    }

    case "hexagon": {
      const pts: Pt[] = Array.from({ length: 6 }, (_, i) => {
        const a = (i * Math.PI) / 3;
        return [50 + 40 * Math.cos(a), 50 + 40 * Math.sin(a)] as Pt;
      });
      return toPaths([generator.polygon(pts, base(TOKENS.emerald))]);
    }

    case "rightAngle":
      return toPaths([
        generator.linearPath([[14, 14], [14, 86], [86, 86]], base(TOKENS.ink)),
        generator.linearPath([[14, 64], [36, 64], [36, 86]], base(TOKENS.ink, { seed: seed + 1, strokeWidth: 2 })),
      ]);
  }
}

const slotBase = (seed: number): Options => ({
  seed,
  roughness: 0.9,
  bowing: 0.8,
  strokeWidth: 1.5,
  fill: undefined,
});

const toD = (d: Drawable): string =>
  generator
    .toPaths(d)
    .filter((p) => p.stroke !== "none")
    .map((p) => p.d)
    .join(" ");

/** Seeded hand-drawn strokes returned as SVG path data (stroke only). Same seed → same path. */
export const roughLine = (seed: number, x1: number, y1: number, x2: number, y2: number): string =>
  toD(generator.line(x1, y1, x2, y2, slotBase(seed)));

export const roughRect = (seed: number, x: number, y: number, w: number, h: number): string =>
  toD(generator.rectangle(x, y, w, h, slotBase(seed)));

export const roughEllipse = (seed: number, cx: number, cy: number, w: number, h: number): string =>
  toD(generator.ellipse(cx, cy, w, h, slotBase(seed)));

export const roughPolygon = (seed: number, pts: Array<[number, number]>): string =>
  toD(generator.polygon(pts, slotBase(seed)));
