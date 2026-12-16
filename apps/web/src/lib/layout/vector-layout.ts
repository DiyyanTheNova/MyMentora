// ---- Path: apps/web/src/lib/layout/vector-layout.ts ----
import type { ActionOf } from "./action-types";
import type { Ink3 } from "./ink";
import { arrowHead, diagramHeight, formatTick, makeMapper, niceTicks, r2, type Box } from "./scale";

export type VectorAction = ActionOf<"draw_vector_diagram">;
export type SegOut = { x1: number; y1: number; x2: number; y2: number };
export type TickOut = { value: number; x: number; y: number; label: string };
export type VectorOut = SegOut & {
  id: string;
  label?: string;
  head: string;
  labelX: number;
  labelY: number;
  ink: Ink3;
  dashed: boolean;
};
export type VPointOut = { id: string; x: number; y: number; label?: string; labelX: number; labelY: number };
export type AngleOut = { key: string; d: string; labelX: number; labelY: number; label?: string };
export type VectorLayout = {
  width: number;
  height: number;
  plot: Box;
  axisX: SegOut | null;
  axisY: SegOut | null;
  xTicks: TickOut[];
  yTicks: TickOut[];
  vectors: VectorOut[];
  points: VPointOut[];
  angles: AngleOut[];
};

export function layoutVectorDiagram(a: VectorAction, width: number): VectorLayout {
  const height = diagramHeight(width);
  const xr = a.space.x_range;
  const yr = a.space.y_range;
  const m = makeMapper(xr, yr, width, height, { l: 30, r: 20, t: 16, b: 26 }, a.space.aspect === "equal");
  const bottom = m.plot.top + m.plot.height;
  const right = m.plot.left + m.plot.width;
  const y0 = yr.min <= 0 && 0 <= yr.max ? m.y(0) : bottom;
  const x0 = xr.min <= 0 && 0 <= xr.max ? m.x(0) : m.plot.left;

  const axisX = a.space.show_axes ? { x1: m.plot.left, y1: y0, x2: right, y2: y0 } : null;
  const axisY = a.space.show_axes ? { x1: x0, y1: bottom, x2: x0, y2: m.plot.top } : null;
  const xTicks: TickOut[] = a.space.show_axes
    ? niceTicks(xr.min, xr.max, 6).filter((v) => v !== 0).map((v) => ({ value: v, x: m.x(v), y: r2(y0 + 15), label: formatTick(v) }))
    : [];
  const yTicks: TickOut[] = a.space.show_axes
    ? niceTicks(yr.min, yr.max, 5).filter((v) => v !== 0).map((v) => ({ value: v, x: r2(x0 - 8), y: r2(m.y(v) + 4), label: formatTick(v) }))
    : [];

  const vectors: VectorOut[] = a.vectors.map((v) => {
    const x1 = m.x(v.from.x);
    const y1 = m.y(v.from.y);
    const x2 = m.x(v.to.x);
    const y2 = m.y(v.to.y);
    const d = Math.hypot(x2 - x1, y2 - y1) || 1;
    let nx = -(y2 - y1) / d;
    let ny = (x2 - x1) / d;
    // Prefer placing horizontal arrow labels above the arrow (ny < 0 in SVG) so they avoid bottom xTicks.
    if (Math.abs(y2 - y1) < 2 && ny > 0) {
      nx = -nx;
      ny = -ny;
    }
    return {
      id: v.id,
      ...(v.label !== undefined ? { label: v.label } : {}),
      x1, y1, x2, y2,
      head: arrowHead(x1, y1, x2, y2),
      labelX: r2((x1 + x2) / 2 + nx * 16),
      labelY: r2((y1 + y2) / 2 + ny * 16),
      ink: v.ink,
      dashed: v.line === "dashed",
    };
  });

  // De-collide collinear / close vector labels cleanly (e.g. "+5" and "undo" on the same axis).
  for (let i = 0; i < vectors.length; i += 1) {
    const cur = vectors[i];
    if (!cur?.label) continue;
    for (let j = 0; j < i; j += 1) {
      const prev = vectors[j];
      if (!prev?.label) continue;
      if (Math.abs(cur.labelX - prev.labelX) < 38 && Math.abs(cur.labelY - prev.labelY) < 18) {
        const dx = cur.x2 - cur.x1;
        const dy = cur.y2 - cur.y1;
        const d = Math.hypot(dx, dy) || 1;
        const nx = -(dy / d);
        const ny = dx / d;
        // Try flipping to the opposite normal side of the arrow, or vertical stagger if already flipped.
        const flippedY = r2((cur.y1 + cur.y2) / 2 - ny * 18);
        if (Math.abs(flippedY - prev.labelY) >= 18) {
          cur.labelX = r2((cur.x1 + cur.x2) / 2 - nx * 18);
          cur.labelY = flippedY;
        } else {
          cur.labelY = r2(prev.labelY - 20);
        }
      }
    }
  }
  const byId = new Map(vectors.map((v) => [v.id, v] as const));

  const angles: AngleOut[] = [];
  a.angles.forEach((g, i) => {
    const v1 = byId.get(g.between[0]);
    const v2 = byId.get(g.between[1]);
    if (!v1 || !v2) return;
    const a1 = Math.atan2(v1.y2 - v1.y1, v1.x2 - v1.x1);
    const a2 = Math.atan2(v2.y2 - v2.y1, v2.x2 - v2.x1);
    let delta = a2 - a1;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta <= -Math.PI) delta += 2 * Math.PI;
    const r = 24 + i * 8;
    const ox = v1.x1;
    const oy = v1.y1;
    const sx = ox + r * Math.cos(a1);
    const sy = oy + r * Math.sin(a1);
    const ex = ox + r * Math.cos(a1 + delta);
    const ey = oy + r * Math.sin(a1 + delta);
    const mid = a1 + delta / 2;
    angles.push({
      key: `${a.id}_ang${i}`,
      d: `M${r2(sx)} ${r2(sy)} A${r} ${r} 0 0 ${delta > 0 ? 1 : 0} ${r2(ex)} ${r2(ey)}`,
      labelX: r2(ox + (r + 14) * Math.cos(mid)),
      labelY: r2(oy + (r + 14) * Math.sin(mid) + 4),
      ...(g.label !== undefined ? { label: g.label } : {}),
    });
  });

  const points: VPointOut[] = a.points.map((p) => ({
    id: p.id,
    x: m.x(p.pos.x),
    y: m.y(p.pos.y),
    ...(p.label !== undefined ? { label: p.label } : {}),
    labelX: r2(m.x(p.pos.x) + 8),
    labelY: r2(m.y(p.pos.y) - 8),
  }));

  return { width, height, plot: m.plot, axisX, axisY, xTicks, yTicks, vectors, points, angles };
}
