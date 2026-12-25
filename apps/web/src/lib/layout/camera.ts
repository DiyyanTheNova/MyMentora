// ---- Path: apps/web/src/lib/layout/camera.ts ----
export type Camera = { x: number; y: number; zoom: number };

export type SafeInsets = {
  top: number;
  bottom: number;
  side: number;
};

export type FrameBounds = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export const MIN_BOARD_ZOOM = 0.35;
export const MAX_BOARD_ZOOM = 2.0;

export function clampBoardZoom(z: number): number {
  return Math.min(MAX_BOARD_ZOOM, Math.max(MIN_BOARD_ZOOM, Math.round(z * 100) / 100));
}

/**
 * Computes camera translate/scale so `frame` is horizontally and vertically
 * centered inside the visible viewport minus floating top/bottom chrome insets.
 */
export function computeCenteredCamera(
  viewport: { width: number; height: number },
  frame: FrameBounds,
  insets: SafeInsets,
  explicitZoom?: number,
): Camera {
  const vw = Math.max(1, viewport.width);
  const vh = Math.max(1, viewport.height);
  const frameW = Math.max(1, frame.width);
  const frameH = Math.max(1, frame.height);

  const availableW = Math.max(1, vw - insets.side * 2);
  const availableH = Math.max(1, vh - insets.top - insets.bottom);

  const zoom =
    explicitZoom !== undefined
      ? clampBoardZoom(explicitZoom)
      : clampBoardZoom(Math.min(1, availableW / frameW, availableH / frameH));

  const scaledW = frameW * zoom;
  const scaledH = frameH * zoom;

  const x = Math.round(insets.side + (availableW - scaledW) / 2 - frame.left * zoom);
  const y =
    scaledH <= availableH
      ? Math.round(insets.top + (availableH - scaledH) / 2 - frame.top * zoom)
      : Math.round(insets.top - frame.top * zoom);

  return { x, y, zoom };
}

/**
 * Computes camera translate/scale so all board frames fit inside the visible
 * viewport minus floating top/bottom chrome insets.
 */
export function computeFitAllCamera(
  viewport: { width: number; height: number },
  content: { width: number; height: number },
  insets: SafeInsets,
): Camera {
  const vw = Math.max(1, viewport.width);
  const vh = Math.max(1, viewport.height);
  const contentW = Math.max(1, content.width);
  const contentH = Math.max(1, content.height);

  const availableW = Math.max(1, vw - insets.side * 2);
  const availableH = Math.max(1, vh - insets.top - insets.bottom);

  const zoom = clampBoardZoom(Math.min(1, availableW / contentW, availableH / contentH));
  const scaledW = contentW * zoom;
  const scaledH = contentH * zoom;

  const x = Math.round(insets.side + (availableW - scaledW) / 2);
  const y =
    scaledH <= availableH
      ? Math.round(insets.top + (availableH - scaledH) / 2)
      : Math.round(insets.top);

  return { x, y, zoom };
}
