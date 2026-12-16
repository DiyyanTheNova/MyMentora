// ---- Path: apps/web/src/components/overlay/capture-board.ts ----
// R-12: fonts.ready → 2× rAF → html-to-image → composite coral strokes → PNG ≤ 4 MB, 200–2400 px per side.
// D22: the PNG lives in memory only; it is never written anywhere on the client either.
import { LIMITS, TOKENS } from "@tutor/shared";
import { toPng } from "html-to-image";
import { strokeToPath, type Stroke } from "../../lib/overlay/stroke-path";

export type BoardSnapshot = { blob: Blob; width: number; height: number; devicePixelRatio: number; strokeCount: number };

const nextFrame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));
const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("capture timeout")), ms))]);

const loadImage = (src: string): Promise<HTMLImageElement> =>
  new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error("image decode failed"));
    img.src = src;
  });

async function renderOnce(root: HTMLElement, w: number, h: number, ratio: number, strokes: readonly Stroke[]): Promise<BoardSnapshot | null> {
  const dataUrl = await withTimeout(
    toPng(root, {
      cacheBust: true,
      pixelRatio: ratio,
      // Overlay toolbar + ripple layer are marked data-capture-skip.
      filter: (node) => !(node instanceof HTMLElement && node.dataset["captureSkip"] !== undefined),
    }),
    8000,
  );
  const img = await loadImage(dataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  // Strokes are stored in board-content CSS px → scale to the bitmap.
  ctx.scale(canvas.width / w, canvas.height / h);
  ctx.fillStyle = TOKENS.coral;
  for (const s of strokes) {
    const d = strokeToPath(s.points);
    if (d) ctx.fill(new Path2D(d));
  }
  const { width, height } = canvas;
  if (Math.min(width, height) < LIMITS.QA_PNG_MIN_DIM || Math.max(width, height) > LIMITS.QA_PNG_MAX_DIM) return null;
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
  if (!blob || blob.size > LIMITS.QA_PNG_MAX_BYTES) return null;
  return {
    blob,
    width,
    height,
    devicePixelRatio: Math.min(3, Math.max(1, window.devicePixelRatio || 1)),
    strokeCount: strokes.length,
  };
}

export async function captureBoard(strokes: readonly Stroke[]): Promise<BoardSnapshot | null> {
  const root = document.getElementById("board-capture-root");
  if (!root) return null;
  await document.fonts.ready;
  await nextFrame();
  await nextFrame();
  const w = Math.max(1, root.scrollWidth);
  const h = Math.max(1, root.scrollHeight);
  const cap = LIMITS.QA_PNG_MAX_DIM / Math.max(w, h);
  const ratios = [Math.min(window.devicePixelRatio || 1, 2, cap), Math.min(1, cap)];
  for (const r of ratios) {
    try {
      const snap = await renderOnce(root, w, h, r, strokes);
      if (snap) return snap;
    } catch {
      /* retry once at pixelRatio 1, then give up → snapshot='failed' (text-only submit) */
    }
  }
  return null;
}
