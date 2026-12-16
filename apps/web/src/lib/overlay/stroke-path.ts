// ---- Path: apps/web/src/lib/overlay/stroke-path.ts ----
// Pure (no DOM): perfect-freehand outline → SVG path. Shared by the overlay and the PNG compositor.
import { getStroke } from "perfect-freehand";

export type StrokePoint = [x: number, y: number, pressure: number];
export type Stroke = { points: StrokePoint[] };

export const STROKE_OPTIONS = { size: 5, thinning: 0.55, smoothing: 0.6, streamline: 0.5 } as const;

const mid = (a: number, b: number): number => (a + b) / 2;
const f = (n: number | undefined): string => (n ?? 0).toFixed(2);

export function outlineToPath(pts: readonly (readonly number[])[]): string {
  const p0 = pts[0];
  const p1 = pts[1];
  const p2 = pts[2];
  if (pts.length < 4 || !p0 || !p1 || !p2) return "";
  let d = `M${f(p0[0])},${f(p0[1])} Q${f(p1[0])},${f(p1[1])} ${f(mid(p1[0] ?? 0, p2[0] ?? 0))},${f(mid(p1[1] ?? 0, p2[1] ?? 0))} T`;
  for (let i = 2; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (!a || !b) continue;
    d += `${f(mid(a[0] ?? 0, b[0] ?? 0))},${f(mid(a[1] ?? 0, b[1] ?? 0))} `;
  }
  return `${d}Z`;
}

export function strokeToPath(points: readonly StrokePoint[]): string {
  return outlineToPath(getStroke([...points], STROKE_OPTIONS));
}
