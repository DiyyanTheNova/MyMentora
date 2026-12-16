// ---- Path: apps/web/src/lib/layout/fraction-layout.ts ----
import type { ActionOf } from "./action-types";
import type { Ink3 } from "./ink";
import { clamp, r2 } from "./scale";

export type FractionAction = ActionOf<"draw_fraction_model">;
export type SliceOut = { d: string; filled: boolean };
export type LineOut = { x1: number; y1: number; x2: number; y2: number };
export type FractionModelOut = {
  id: string;
  shape: "circle" | "bar";
  cx: number;
  cy: number;
  r: number;
  rect: { x: number; y: number; w: number; h: number } | null;
  fullCircle: boolean;
  slices: SliceOut[];
  solid: LineOut[];
  dashed: LineOut[]; // re-cut lines (equivalent fractions) render dashed
  fracLabel: string;
  fracX: number;
  fracY: number;
  label?: string;
  labelY: number;
  ink: Ink3;
};
export type SymbolOut = { key: string; text: string; x: number; y: number };
export type FractionLayout = { width: number; height: number; models: FractionModelOut[]; symbols: SymbolOut[] };

export function layoutFractionModels(a: FractionAction, width: number): FractionLayout {
  const n = a.models.length;
  const gap = 16;
  const isCircle = a.shape === "circle";
  const per = (Math.max(120, width - 16) - (n - 1) * gap) / n;
  const size = isCircle ? clamp(per, 72, 140) : clamp(per, 90, 240);
  const rowW = n * size + (n - 1) * gap;
  const outW = Math.max(width, rowW + 16);
  const startX = (outW - rowW) / 2;
  const top = 10;
  const shapeH = isCircle ? size : 40;
  const centerY = top + shapeH / 2;
  const fracY = top + shapeH + 20;
  const hasLabel = a.models.some((m) => m.label !== undefined);
  const height = r2(fracY + (hasLabel ? 20 : 0) + 12);

  const models: FractionModelOut[] = a.models.map((m, i) => {
    const x0 = startX + i * (size + gap);
    const d = m.denominator;
    const rd = m.recut_denominator;
    const step = rd !== undefined ? rd / d : 0;
    const solid: LineOut[] = [];
    const dashed: LineOut[] = [];
    const slices: SliceOut[] = [];
    let fullCircle = false;
    const fracLabel =
      rd !== undefined ? `${m.numerator}/${d} = ${m.numerator * step}/${rd}` : `${m.numerator}/${d}`;
    const common = {
      id: m.id,
      shape: a.shape,
      fracLabel,
      fracX: r2(x0 + size / 2),
      fracY: r2(fracY),
      ...(m.label !== undefined ? { label: m.label } : {}),
      labelY: r2(fracY + 18),
      ink: m.ink,
    } as const;

    if (isCircle) {
      const r = size / 2 - 2;
      const cx = x0 + size / 2;
      const cy = centerY;
      const pt = (ang: number, rad: number): [number, number] => [r2(cx + rad * Math.cos(ang)), r2(cy + rad * Math.sin(ang))];
      const spoke = (ang: number): LineOut => {
        const [ex, ey] = pt(ang, r);
        return { x1: r2(cx), y1: r2(cy), x2: ex, y2: ey };
      };
      if (d === 1) {
        fullCircle = true;
        slices.push({ d: "", filled: m.numerator >= 1 });
      } else {
        for (let k = 0; k < d; k += 1) {
          const a0 = -Math.PI / 2 + (k * 2 * Math.PI) / d;
          const a1 = -Math.PI / 2 + ((k + 1) * 2 * Math.PI) / d;
          const [sx, sy] = pt(a0, r);
          const [ex, ey] = pt(a1, r);
          slices.push({
            d: `M${r2(cx)} ${r2(cy)} L${sx} ${sy} A${r2(r)} ${r2(r)} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${ex} ${ey} Z`,
            filled: k < m.numerator,
          });
          solid.push(spoke(a0));
        }
      }
      if (rd !== undefined) {
        for (let k = 0; k < rd; k += 1) {
          if (k % step === 0 && d !== 1) continue; // an original solid cut
          dashed.push(spoke(-Math.PI / 2 + (k * 2 * Math.PI) / rd));
        }
      }
      return { ...common, cx: r2(cx), cy: r2(cy), r: r2(r), rect: null, fullCircle, slices, solid, dashed };
    }

    const rect = { x: r2(x0), y: top, w: r2(size), h: 40 };
    const vline = (frac: number): LineOut => {
      const x = r2(rect.x + rect.w * frac);
      return { x1: x, y1: rect.y, x2: x, y2: rect.y + rect.h };
    };
    for (let k = 0; k < d; k += 1) {
      const xa = r2(rect.x + (rect.w * k) / d);
      const xb = r2(rect.x + (rect.w * (k + 1)) / d);
      slices.push({ d: `M${xa} ${rect.y} H${xb} V${rect.y + rect.h} H${xa} Z`, filled: k < m.numerator });
      if (k > 0) solid.push(vline(k / d));
    }
    if (rd !== undefined) {
      for (let k = 1; k < rd; k += 1) if (k % step !== 0) dashed.push(vline(k / rd));
    }
    return { ...common, cx: r2(x0 + size / 2), cy: r2(centerY), r: 0, rect, fullCircle: false, slices, solid, dashed };
  });

  const symbols: SymbolOut[] = [];
  return { width: r2(outW), height, models, symbols };
}
