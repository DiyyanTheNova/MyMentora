// ---- Path: apps/web/src/lib/layout/plot-config.ts ----
import { isSafeExpr } from "@tutor/shared";
import type { ActionOf } from "./action-types";
import type { Ink3 } from "./ink";
import { clamp, diagramHeight, formatTick, makeMapper, niceTicks, type Box, type Range } from "./scale";

export type Fn = (x: number) => number;
export type Pt = { x: number; y: number };

/* ───────── safe expression evaluator: no eval, no Function (S-14, D8) ───────── */

type Tok = { k: "num"; v: number } | { k: "id"; v: string } | { k: "op"; v: string };

const FUNCS: Readonly<Record<string, Fn>> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, exp: Math.exp, log: Math.log, sqrt: Math.sqrt, abs: Math.abs,
};
const CONSTS: Readonly<Record<string, number>> = { pi: Math.PI, e: Math.E };
const hasOwn = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

function tokenize(src: string): Tok[] | null {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src.charAt(i);
    if (/\s/.test(c)) {
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i));
      if (!m) return null;
      out.push({ k: "num", v: Number(m[0]) });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
      if (!m) return null;
      out.push({ k: "id", v: m[0] });
      i += m[0].length;
      continue;
    }
    if ("+-*/^()".includes(c)) {
      out.push({ k: "op", v: c });
      i += 1;
      continue;
    }
    return null; // commas etc.
  }
  return out;
}

/** Compiles an allow-listed expression in `x` to a closure; null when unsafe or malformed. Supports implicit multiplication (2x, (x+1)(x-1)). */
export function compileExpr(src: string): Fn | null {
  if (!isSafeExpr(src)) return null;
  const toks = tokenize(src);
  if (!toks || toks.length === 0 || toks.length > 200) return null;
  const tokens: Tok[] = toks;
  let pos = 0;
  let ok = true;
  let depth = 0;
  const NAN: Fn = () => Number.NaN;
  const fail = (): Fn => {
    ok = false;
    return NAN;
  };
  const isOp = (v: string): boolean => {
    const t = tokens[pos];
    return t !== undefined && t.k === "op" && t.v === v;
  };

  function parseExpr(): Fn {
    let left = parseTerm();
    while (isOp("+") || isOp("-")) {
      const plus = isOp("+");
      pos += 1;
      const l = left;
      const r = parseTerm();
      left = plus ? (x) => l(x) + r(x) : (x) => l(x) - r(x);
    }
    return left;
  }
  function parseTerm(): Fn {
    let left = parseUnary();
    for (;;) {
      const l = left;
      if (isOp("*")) {
        pos += 1;
        const r = parseUnary();
        left = (x) => l(x) * r(x);
      } else if (isOp("/")) {
        pos += 1;
        const r = parseUnary();
        left = (x) => l(x) / r(x);
      } else {
        const t = tokens[pos];
        if (t !== undefined && (t.k === "id" || (t.k === "op" && t.v === "("))) {
          const r = parseUnary(); // implicit multiplication
          left = (x) => l(x) * r(x);
        } else break;
      }
    }
    return left;
  }
  function parseUnary(): Fn {
    if (isOp("-")) {
      pos += 1;
      const v = parseUnary();
      return (x) => -v(x);
    }
    if (isOp("+")) {
      pos += 1;
      return parseUnary();
    }
    return parsePower();
  }
  function parsePower(): Fn {
    const base = parsePrimary();
    if (isOp("^")) {
      pos += 1;
      const e = parseUnary();
      return (x) => Math.pow(base(x), e(x));
    }
    return base;
  }
  function parsePrimary(): Fn {
    depth += 1;
    if (depth > 24) return fail();
    const t = tokens[pos];
    let result: Fn;
    if (t === undefined) result = fail();
    else if (t.k === "num") {
      pos += 1;
      const v = t.v;
      result = () => v;
    } else if (t.k === "id") {
      pos += 1;
      if (hasOwn(FUNCS, t.v)) {
        const f = FUNCS[t.v];
        if (f === undefined || !isOp("(")) result = fail();
        else {
          pos += 1;
          const arg = parseExpr();
          if (!isOp(")")) result = fail();
          else {
            pos += 1;
            result = (x) => f(arg(x));
          }
        }
      } else if (t.v === "x") result = (x) => x;
      else if (hasOwn(CONSTS, t.v)) {
        const c = CONSTS[t.v] ?? Number.NaN;
        result = () => c;
      } else result = fail();
    } else if (t.v === "(") {
      pos += 1;
      const inner = parseExpr();
      if (!isOp(")")) result = fail();
      else {
        pos += 1;
        result = inner;
      }
    } else result = fail();
    depth -= 1;
    return result;
  }

  const fn = parseExpr();
  if (pos !== tokens.length) ok = false;
  return ok ? fn : null;
}

/** Samples into polylines, breaking at non-finite values, runaway values and asymptote jumps. */
export function samplePolylines(fn: Fn, xd: Range, yd: Range, n = 240): Pt[][] {
  const span = yd.max - yd.min > 0 ? yd.max - yd.min : 1;
  const lo = yd.min - 4 * span;
  const hi = yd.max + 4 * span;
  const lines: Pt[][] = [];
  let cur: Pt[] = [];
  let prev: number | null = null;
  for (let i = 0; i <= n; i += 1) {
    const x = xd.min + ((xd.max - xd.min) * i) / n;
    const y = fn(x);
    if (!Number.isFinite(y) || y < lo || y > hi) {
      if (cur.length > 1) lines.push(cur);
      cur = [];
      prev = null;
      continue;
    }
    if (prev !== null && Math.abs(y - prev) > 2 * span && Math.sign(y) !== Math.sign(prev)) {
      if (cur.length > 1) lines.push(cur);
      cur = [];
    }
    cur.push({ x, y });
    prev = y;
  }
  if (cur.length > 1) lines.push(cur);
  return lines;
}

/** y-domain from the 2nd–98th percentile of samples (robust to asymptotes), padded 10 %. */
export function autoYDomain(fns: readonly Fn[], xd: Range): Range {
  const ys: number[] = [];
  for (const fn of fns) {
    for (let i = 0; i <= 120; i += 1) {
      const y = fn(xd.min + ((xd.max - xd.min) * i) / 120);
      if (Number.isFinite(y) && Math.abs(y) <= 1e4) ys.push(y);
    }
  }
  if (ys.length === 0) return { min: -10, max: 10 };
  ys.sort((a, b) => a - b);
  let lo = ys[Math.floor(0.02 * (ys.length - 1))] ?? -10;
  let hi = ys[Math.ceil(0.98 * (ys.length - 1))] ?? 10;
  if (hi - lo < 1e-6) {
    lo -= 1;
    hi += 1;
  }
  const pad = (hi - lo) * 0.1;
  return { min: lo - pad, max: hi + pad };
}

/* ───────── layout ───────── */

export type PlotAction = ActionOf<"plot_function">;
export type PlotCurve = { key: string; ink: Ink3; d: string; label?: string; labelX: number; labelY: number };
export type PlotTick = { value: number; px: number; label: string };
export type PlotLayout = {
  width: number;
  height: number;
  plot: Box;
  xTicks: PlotTick[];
  yTicks: PlotTick[];
  axisXAt: number | null; // pixel y of the x-axis (y = 0) when inside the plot
  axisYAt: number | null; // pixel x of the y-axis (x = 0) when inside the plot
  curves: PlotCurve[];
  points: Array<{ key: string; x: number; y: number; label?: string }>;
  skipped: number; // expressions that failed to compile (never evaluated)
};

export function buildPlot(a: PlotAction, width: number): PlotLayout {
  const height = diagramHeight(width);
  const xd = a.x_domain;
  const usable: Array<{ f: PlotAction["functions"][number]; i: number; fn: Fn }> = [];
  let skipped = 0;
  a.functions.forEach((f, i) => {
    const fn = compileExpr(f.expr);
    if (fn) usable.push({ f, i, fn });
    else skipped += 1;
  });
  const yd = a.y_domain ?? autoYDomain(usable.map((u) => u.fn), xd);
  const m = makeMapper(xd, yd, width, height, { l: 40, r: 14, t: 12, b: 26 }, false);

  const curves: PlotCurve[] = usable.map(({ f, i, fn }) => {
    const lines = samplePolylines(fn, xd, yd);
    const d = lines
      .map((line) => line.map((p, k) => `${k === 0 ? "M" : "L"}${m.x(p.x)} ${m.y(p.y)}`).join(" "))
      .join(" ");
    const lastLine = lines[lines.length - 1];
    const end = lastLine?.[lastLine.length - 1];
    return {
      key: `${a.id}_f${i}`,
      ink: f.ink,
      d,
      ...(f.label !== undefined ? { label: f.label } : {}),
      labelX: end ? clamp(m.x(end.x) - 4, m.plot.left, m.plot.left + m.plot.width) : m.plot.left,
      labelY: end ? clamp(m.y(end.y) - 8, m.plot.top + 10, m.plot.top + m.plot.height) : m.plot.top,
    };
  });

  return {
    width,
    height,
    plot: m.plot,
    xTicks: niceTicks(xd.min, xd.max, 6).map((v) => ({ value: v, px: m.x(v), label: formatTick(v) })),
    yTicks: niceTicks(yd.min, yd.max, 5).map((v) => ({ value: v, px: m.y(v), label: formatTick(v) })),
    axisXAt: yd.min <= 0 && 0 <= yd.max ? m.y(0) : null,
    axisYAt: xd.min <= 0 && 0 <= xd.max ? m.x(0) : null,
    curves,
    points: a.points
      .filter((p) => p.x >= xd.min && p.x <= xd.max && p.y >= yd.min && p.y <= yd.max)
      .map((p, i) => ({ key: `${a.id}_p${i}`, x: m.x(p.x), y: m.y(p.y), ...(p.label !== undefined ? { label: p.label } : {}) })),
    skipped,
  };
}
