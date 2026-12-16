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
