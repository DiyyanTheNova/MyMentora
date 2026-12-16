// ---- Path: apps/web/src/components/composer/SketchPad.tsx ----
"use client";

// Inline freehand notebook canvas powered by perfect-freehand SVG paths.
// Renders clean <path> elements in component state and exports <=1024px WebP on submit.
import { getStroke } from "perfect-freehand";
import { Eraser, Undo2 } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, useState, type PointerEvent as ReactPointerEvent, type Ref } from "react";
import { TOKENS } from "@tutor/shared";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { cn } from "@/lib/utils/cn";

type InkName = "charcoal" | "coral" | "emerald";
type Stroke = { id: number; ink: InkName; pathData: string; points: number[][] };

const INK_HEX: Record<InkName, string> = {
  charcoal: TOKENS.ink,
  coral: TOKENS.coral,
  emerald: TOKENS.emerald,
};

const INKS: ReadonlyArray<{
  name: InkName;
  labelKey: "new.sketch.ink.charcoal" | "new.sketch.ink.coral" | "new.sketch.ink.emerald";
}> = [
  { name: "charcoal", labelKey: "new.sketch.ink.charcoal" },
  { name: "coral", labelKey: "new.sketch.ink.coral" },
  { name: "emerald", labelKey: "new.sketch.ink.emerald" },
];

function outlineToPath(pts: number[][]): string {
  const first = pts[0];
  if (!first || pts.length < 2) return "";
  let d = `M ${(first[0] ?? 0).toFixed(2)} ${(first[1] ?? 0).toFixed(2)} Q`;
  for (let i = 0; i < pts.length; i += 1) {
    const p = pts[i];
    const n = pts[(i + 1) % pts.length];
    if (!p || !n) continue;
    const x0 = p[0] ?? 0;
    const y0 = p[1] ?? 0;
    const x1 = n[0] ?? 0;
    const y1 = n[1] ?? 0;
    d += ` ${x0.toFixed(2)} ${y0.toFixed(2)} ${((x0 + x1) / 2).toFixed(2)} ${((y0 + y1) / 2).toFixed(2)}`;
  }
  return `${d} Z`;
}

export interface SketchPadHandle {
  hasStrokes(): boolean;
  exportWebp(maxDim?: number): Promise<Blob | null>;
}

export function SketchPad({
  onStrokeChange,
  ref,
}: {
  onStrokeChange?: (count: number) => void;
  ref?: Ref<SketchPadHandle>;
}) {
  const { t } = useLocale();
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [current, setCurrent] = useState<Stroke | null>(null);
  const [ink, setInk] = useState<InkName>("charcoal");
  const nextId = useRef(1);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const lastNotifiedCount = useRef(0);

  // Notify parent after commit so parent setState never runs inside a SketchPad render or state updater.
  useEffect(() => {
    if (lastNotifiedCount.current !== strokes.length) {
      lastNotifiedCount.current = strokes.length;
      onStrokeChange?.(strokes.length);
    }
  }, [strokes.length, onStrokeChange]);

  const buildPath = (points: number[][]): string =>
    outlineToPath(
      getStroke(points, {
        size: 5,
        thinning: 0.5,
        smoothing: 0.5,
        streamline: 0.5,
        simulatePressure: true,
      }),
    );

  const local = (e: ReactPointerEvent<SVGSVGElement>): number[] => {
    const rect = svgRef.current?.getBoundingClientRect();
    return [e.clientX - (rect?.left ?? 0), e.clientY - (rect?.top ?? 0), e.pressure || 0.5];
  };

  const onDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const id = nextId.current;
    nextId.current += 1;
    const pts = [local(e)];
    setCurrent({ id, ink, points: pts, pathData: buildPath(pts) });
  };

  const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!current) return;
    const p = local(e);
    setCurrent((c) => {
      if (!c) return c;
      const pts = [...c.points, p];
      return { ...c, points: pts, pathData: buildPath(pts) };
    });
  };

  const finish = () => {
    if (!current) return;
    const finished = current;
    setCurrent(null);
    setStrokes((prev) => [...prev, finished]);
  };

  const all = current ? [...strokes, current] : strokes;

  useImperativeHandle(
    ref,
    () => ({
      hasStrokes: () => strokes.length > 0,
      exportWebp: async (maxDim = 1024): Promise<Blob | null> => {
        if (strokes.length === 0) return null;
        try {
          const rect = svgRef.current?.getBoundingClientRect();
          const srcW = Math.max(320, Math.round(rect?.width ?? 640));
          const srcH = Math.max(180, Math.round(rect?.height ?? 240));
          const scale = Math.min(2, maxDim / Math.max(srcW, srcH));
          const w = Math.max(1, Math.min(maxDim, Math.round(srcW * scale)));
          const h = Math.max(1, Math.min(maxDim, Math.round(srcH * scale)));

          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) return null;

          ctx.fillStyle = TOKENS.paper;
          ctx.fillRect(0, 0, w, h);
          ctx.scale(w / srcW, h / srcH);
          for (const s of strokes) {
            if (!s.pathData) continue;
            ctx.fillStyle = INK_HEX[s.ink];
            ctx.fill(new Path2D(s.pathData));
          }

          return await new Promise<Blob | null>((resolve) => {
            canvas.toBlob((blob) => resolve(blob), "image/webp", 0.85);
          });
        } catch {
          return null;
        }
      },
    }),
    [strokes],
  );

  return (
    <div className="relative overflow-hidden rounded-xl border border-ink/15 bg-paper dot-grid">
      {/* Top-left ink picker */}
      <div
        role="radiogroup"
        aria-label={t("new.sketch.ink")}
        className="absolute left-2.5 top-2.5 z-10 flex items-center gap-1.5 rounded-full border border-ink/15 bg-card/95 px-2 py-1 shadow-xs"
      >
        {INKS.map((i) => (
          <label
            key={i.name}
            className={cn(
              "relative size-5 cursor-pointer rounded-full border border-ink/40 transition-transform hover:scale-110 has-checked:scale-110 has-checked:ring-2 has-checked:ring-ink has-checked:ring-offset-1",
            )}
            style={{ backgroundColor: INK_HEX[i.name] }}
            title={t(i.labelKey)}
          >
            <input
              type="radio"
              name="sketch-ink"
              value={i.name}
              checked={ink === i.name}
              onChange={() => setInk(i.name)}
              className="sr-only"
              aria-label={t(i.labelKey)}
            />
          </label>
        ))}
      </div>

      {/* Top-right corner Undo / Clear */}
      <div className="absolute right-2.5 top-2.5 z-10 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setStrokes((s) => s.slice(0, -1))}
          disabled={strokes.length === 0}
          aria-label={t("new.sketch.undo")}
          title={t("new.sketch.undo")}
          className="inline-flex h-8 items-center gap-1 rounded-full border border-ink/20 bg-card px-2.5 text-xs font-semibold text-ink transition-colors hover:bg-paper disabled:opacity-40"
        >
          <Undo2 aria-hidden="true" className="size-3.5" />
          <span className="hidden sm:inline">{t("new.sketch.undo")}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setStrokes([]);
            setCurrent(null);
          }}
          disabled={strokes.length === 0}
          aria-label={t("new.sketch.clear")}
          title={t("new.sketch.clear")}
          className="inline-flex h-8 items-center gap-1 rounded-full border border-ink/20 bg-card px-2.5 text-xs font-semibold text-ink transition-colors hover:bg-paper disabled:opacity-40"
        >
          <Eraser aria-hidden="true" className="size-3.5" />
          <span className="hidden sm:inline">{t("new.sketch.clear")}</span>
        </button>
      </div>

      {all.length === 0 && (
        <p className="pointer-events-none absolute inset-x-0 bottom-3 text-center font-hand text-sm text-ink-muted">
          {t("new.write.placeholderHint")}
        </p>
      )}

      <svg
        ref={svgRef}
        role="img"
        aria-label={t("new.sketch.canvasLabel")}
        className="block h-52 w-full cursor-crosshair sm:h-60"
        style={{ touchAction: "none" }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={finish}
        onPointerCancel={finish}
      >
        {all.map((s) => (
          <path key={s.id} d={s.pathData} fill={INK_HEX[s.ink]} />
        ))}
      </svg>
    </div>
  );
}
