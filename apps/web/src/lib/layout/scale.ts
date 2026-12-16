// ---- Path: apps/web/src/lib/layout/scale.ts ----
export type Range = { min: number; max: number };
export type Box = { left: number; top: number; width: number; height: number };
export type Pad = { l: number; r: number; t: number; b: number };
export type Mapper = {
  x: (v: number) => number;
  y: (v: number) => number;
  pxPerX: number;
  pxPerY: number;
  plot: Box;
};

export const r2 = (n: number): number => Math.round(n * 100) / 100;
export const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

export const MIN_BOARD_WIDTH = 240;
export const MAX_BOARD_WIDTH = 760;
export const DEFAULT_BOARD_WIDTH = 640;

/** Buckets the measured container width to multiples of 8 so a resize does not re-layout on every pixel. */
export function bucketWidth(w: number): number {
  return clamp(Math.floor(w / 8) * 8, MIN_BOARD_WIDTH, MAX_BOARD_WIDTH);
}

/** Diagram height as a pure function of width (D8: layout code decides all pixels). */
export function diagramHeight(width: number): number {
  return Math.round(clamp(width * 0.62, 180, 340));
}

/** Maps math coordinates to pixels. y is inverted. `equal` keeps 1 unit of x = 1 unit of y. */
export function makeMapper(xr: Range, yr: Range, width: number, height: number, pad: Pad, equal: boolean): Mapper {
  const spanX = xr.max - xr.min > 0 ? xr.max - xr.min : 1;
  const spanY = yr.max - yr.min > 0 ? yr.max - yr.min : 1;
  const availW = Math.max(1, width - pad.l - pad.r);
  const availH = Math.max(1, height - pad.t - pad.b);
  let pxX = availW / spanX;
  let pxY = availH / spanY;
  if (equal) {
    const s = Math.min(pxX, pxY);
    pxX = s;
    pxY = s;
  }
  const plotW = spanX * pxX;
  const plotH = spanY * pxY;
  const left = pad.l + (availW - plotW) / 2;
  const top = pad.t + (availH - plotH) / 2;
  return {
    x: (v) => r2(left + (v - xr.min) * pxX),
    y: (v) => r2(top + (yr.max - v) * pxY),
    pxPerX: pxX,
    pxPerY: pxY,
    plot: { left: r2(left), top: r2(top), width: r2(plotW), height: r2(plotH) },
  };
}

/** 1-2-5 tick values inside [min,max]. Never returns -0. */
export function niceTicks(min: number, max: number, target = 6): number[] {
  const span = max - min;
  if (!(span > 0)) return [];
  const raw = span / Math.max(1, target);
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / pow;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
  const out: number[] = [];
  const start = Math.ceil(min / step - 1e-9);
  for (let k = start; k * step <= max + step * 1e-9 && out.length < 50; k += 1) {
    const v = Number((k * step).toFixed(10));
    out.push(v === 0 ? 0 : v);
  }
  return out;
}

export function formatTick(v: number): string {
  return String(Number(v.toFixed(4)));
}

/** Triangle arrow head ending at (x2,y2), pointing away from (x1,y1). Returns an SVG `points` string. */
export function arrowHead(x1: number, y1: number, x2: number, y2: number, len = 10, half = 4.5): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const d = Math.hypot(dx, dy) || 1;
  const ux = dx / d;
  const uy = dy / d;
  const nx = -uy;
  const ny = ux;
  const bx = x2 - ux * len;
  const by = y2 - uy * len;
  const pts: Array<[number, number]> = [
    [x2, y2],
    [bx + nx * half, by + ny * half],
    [bx - nx * half, by - ny * half],
  ];
  return pts.map(([px, py]) => `${r2(px)},${r2(py)}`).join(" ");
}

export function polylinePath(points: ReadonlyArray<{ x: number; y: number }>): string {
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${r2(p.x)} ${r2(p.y)}`).join(" ");
}
