// ---- Path: apps/web/src/lib/overlay/ink-coords.ts ----
export type InkPoint = { x: number; y: number; scale: number };

export type CalRectLike = {
  getBoundingClientRect: () => { left: number; top: number; width: number; height: number };
};

/**
 * Converts viewport clientX/clientY into world coordinates using a 100x100
 * calibration <rect> inside the transformed ink <svg>. Immune to padding,
 * centering, sidebar width, and CSS transform-origin offsets.
 */
export function clientToInkPointFromRect(
  rectEl: CalRectLike | null,
  clientX: number,
  clientY: number,
): InkPoint | null {
  if (!rectEl) return null;
  const r = rectEl.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  const scaleX = r.width / 100;
  const scaleY = r.height / 100;
  return {
    x: (clientX - r.left) / scaleX,
    y: (clientY - r.top) / scaleY,
    scale: scaleX,
  };
}

/**
 * Minimum squared distance from point (px, py) to line segment (ax, ay) -> (bx, by).
 */
export function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq === 0) return (px - ax) ** 2 + (py - ay) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / lenSq));
  const cx = ax + t * vx;
  const cy = ay + t * vy;
  return (px - cx) ** 2 + (py - cy) ** 2;
}

/**
 * Returns true if any stroke point is within `radius` of the eraser sweep segment
 * (ax, ay) -> (bx, by), or if the eraser point (bx, by) is within `radius` of any
 * stroke segment (handles fast drags AND long sparse strokes accurately).
 */
export function strokeHitsEraser(
  points: readonly (readonly [number, number, ...number[]])[],
  ax: number,
  ay: number,
  bx: number,
  by: number,
  radius: number,
): boolean {
  if (points.length === 0) return false;
  const rSq = radius * radius;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!p) continue;
    if (pointToSegmentDistSq(p[0], p[1], ax, ay, bx, by) <= rSq) return true;
    if (i > 0) {
      const prev = points[i - 1];
      if (prev && pointToSegmentDistSq(bx, by, prev[0], prev[1], p[0], p[1]) <= rSq) {
        return true;
      }
    }
  }
  return false;
}
