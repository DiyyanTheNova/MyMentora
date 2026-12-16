// ---- Path: apps/web/src/lib/layout/geometry-layout.ts ----
import type { ActionOf } from "./action-types";
import type { Ink3 } from "./ink";
import { clamp, makeMapper, r2, type Box } from "./scale";

export type GeometryAction = ActionOf<"draw_geometry">;
export type GPointOut = { id: string; x: number; y: number; label?: string; labelX: number; labelY: number };
export type GShapeOut = { id: string; points: string; fill: boolean; ink: Ink3 };
export type GSegmentOut = {
  id: string; x1: number; y1: number; x2: number; y2: number;
  label?: string; labelX: number; labelY: number; dashed: boolean; ink: Ink3;
};
export type GMarkOut = {
  key: string;
  kind: "right_angle" | "angle_arc" | "equal_sides";
  paths: string[];
  label?: string;
  labelX: number;
  labelY: number;
};
export type GeometryLayout = {
  width: number;
  height: number;
  plot: Box;
  points: GPointOut[];
  shapes: GShapeOut[];
  segments: GSegmentOut[];
  marks: GMarkOut[];
};

const unit = (dx: number, dy: number): [number, number] => {
  const d = Math.hypot(dx, dy) || 1;
  return [dx / d, dy / d];
};

export function layoutGeometry(a: GeometryAction, width: number): GeometryLayout {
  const height = Math.round(clamp(width * 0.7, 190, 360));
  const m = makeMapper(a.space.x_range, a.space.y_range, width, height, { l: 28, r: 28, t: 24, b: 24 }, true);
  const px = new Map(a.points.map((p) => [p.id, { x: m.x(p.pos.x), y: m.y(p.pos.y) }] as const));
  const n = a.points.length || 1;
  const centroid = {
    x: a.points.reduce((s, p) => s + (px.get(p.id)?.x ?? 0), 0) / n,
    y: a.points.reduce((s, p) => s + (px.get(p.id)?.y ?? 0), 0) / n,
  };

  const points: GPointOut[] = a.points.map((p) => {
    const q = px.get(p.id) ?? { x: 0, y: 0 };
    const [ux, uy] = q.x === centroid.x && q.y === centroid.y ? [0, -1] : unit(q.x - centroid.x, q.y - centroid.y);
    return {
      id: p.id, x: q.x, y: q.y,
      ...(p.label !== undefined ? { label: p.label } : {}),
      labelX: r2(q.x + ux * 14), labelY: r2(q.y + uy * 14 + 4),
    };
  });

  const shapes: GShapeOut[] = [];

  const segments: GSegmentOut[] = [];
  a.segments.forEach((sg) => {
    const f = px.get(sg.from);
    const t = px.get(sg.to);
    if (!f || !t) return;
    const [ux, uy] = unit(t.x - f.x, t.y - f.y);
    segments.push({
      id: sg.id, x1: f.x, y1: f.y, x2: t.x, y2: t.y,
      ...(sg.label !== undefined ? { label: sg.label } : {}),
      labelX: r2((f.x + t.x) / 2 - uy * 13), labelY: r2((f.y + t.y) / 2 + ux * 13 + 4),
      dashed: sg.line === "dashed", ink: sg.ink,
    });
  });

  const marks: GMarkOut[] = [];
  a.right_angles.forEach((ra, i) => {
    const key = `${a.id}_ra${i}`;
    const o = px.get(ra.at);
    const p1 = px.get(ra.between[0]);
    const p2 = px.get(ra.between[1]);
    if (!o || !p1 || !p2) return;
    const [ux, uy] = unit(p1.x - o.x, p1.y - o.y);
    const [vx, vy] = unit(p2.x - o.x, p2.y - o.y);
    const s = 12;
    const a1 = { x: o.x + ux * s, y: o.y + uy * s };
    const a2 = { x: a1.x + vx * s, y: a1.y + vy * s };
    const a3 = { x: o.x + vx * s, y: o.y + vy * s };
    marks.push({
      key,
      kind: "right_angle",
      paths: [`M${r2(a1.x)} ${r2(a1.y)} L${r2(a2.x)} ${r2(a2.y)} L${r2(a3.x)} ${r2(a3.y)}`],
      labelX: 0,
      labelY: 0,
    });
  });

  return { width, height, plot: m.plot, points, shapes, segments, marks };
}
