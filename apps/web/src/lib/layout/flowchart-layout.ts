// ---- Path: apps/web/src/lib/layout/flowchart-layout.ts ----
import type { ActionOf } from "./action-types";
import { arrowHead, r2 } from "./scale";
import { wrapText } from "./text";

export type FlowAction = ActionOf<"draw_flowchart">;
export type FlowKind = "start_end" | "process" | "decision" | "io";
export type FlowNodeOut = { id: string; kind: FlowKind; cx: number; cy: number; w: number; h: number; lines: string[] };
export type FlowEdgeOut = {
  key: string;
  from: string;
  to: string;
  d: string;
  head: string;
  labelX: number;
  labelY: number;
  label?: string;
  back: boolean;
};
export type FlowLayout = { width: number; height: number; direction: "TB" | "LR"; nodes: FlowNodeOut[]; edges: FlowEdgeOut[] };

const NODE_GAP = 28;
const MARGIN = 16;

function nodeSize(kind: FlowKind, label: string): { w: number; h: number; lines: string[] } {
  const lines = wrapText(label, kind === "decision" ? 14 : 18, 3);
  const longest = Math.max(1, ...lines.map((l) => l.length));
  let w = Math.min(170, Math.max(84, longest * 7 + 28));
  let h = Math.max(38, lines.length * 16 + 22);
  if (kind === "decision") {
    w = Math.round(w * 1.35);
    h = Math.round(h * 1.5);
  }
  if (kind === "io") w += 16;
  return { w, h, lines };
}

/** DFS back-edge detection + longest-path ranks over the remaining (acyclic) edges. */
function analyze(ids: readonly string[], edges: ReadonlyArray<{ from: string; to: string }>) {
  const known = new Set(ids);
  const out = new Map<string, number[]>();
  const indeg = new Map<string, number>();
  edges.forEach((e, i) => {
    if (!known.has(e.from) || !known.has(e.to)) return;
    out.set(e.from, [...(out.get(e.from) ?? []), i]);
    indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1);
  });
  const color = new Map<string, number>();
  const back = new Set<number>();
  const visit = (id: string): void => {
    color.set(id, 1);
    for (const ei of out.get(id) ?? []) {
      const e = edges[ei];
      if (!e) continue;
      const c = color.get(e.to) ?? 0;
      if (c === 1) back.add(ei);
      else if (c === 0) visit(e.to);
    }
    color.set(id, 2);
  };
  for (const id of [...ids.filter((i) => (indeg.get(i) ?? 0) === 0), ...ids]) {
    if ((color.get(id) ?? 0) === 0) visit(id);
  }
  const rank = new Map<string, number>(ids.map((id) => [id, 0] as const));
  for (let pass = 0; pass < ids.length; pass += 1) {
    let changed = false;
    edges.forEach((e, i) => {
      if (back.has(i) || !known.has(e.from) || !known.has(e.to)) return;
      const rf = rank.get(e.from) ?? 0;
      if ((rank.get(e.to) ?? 0) < rf + 1) {
        rank.set(e.to, rf + 1);
        changed = true;
      }
    });
    if (!changed) break;
  }
  return { rank, back };
}

function boundary(n: FlowNodeOut, tx: number, ty: number): [number, number] {
  const dx = tx - n.cx;
  const dy = ty - n.cy;
  if (dx === 0 && dy === 0) return [n.cx, n.cy];
  const hw = n.w / 2;
  const hh = n.h / 2;
  const t =
    n.kind === "decision"
      ? 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh)
      : 1 / Math.max(Math.abs(dx) / hw, Math.abs(dy) / hh);
  return [r2(n.cx + dx * t), r2(n.cy + dy * t)];
}

export function layoutFlowchart(a: FlowAction, width: number): FlowLayout {
  const direction: "TB" | "LR" = a.direction === "LR" && width >= 480 ? "LR" : "TB";
  const horizontal = direction === "LR";
  const ids = a.nodes.map((n) => n.id);
  const edgesIn = a.edges.filter((e) => e.from !== e.to); // self-loops are not drawn
  const { rank, back } = analyze(ids, edgesIn);

  const sizes = new Map(a.nodes.map((n) => [n.id, { kind: n.kind as FlowKind, ...nodeSize(n.kind, n.label) }] as const));

  // layers, ordered by barycenter of predecessors (stable by input order)
  const layerCount = Math.max(...ids.map((id) => rank.get(id) ?? 0)) + 1;
  const layers: string[][] = Array.from({ length: layerCount }, () => []);
  for (const id of ids) layers[rank.get(id) ?? 0]?.push(id);
  for (let r = 1; r < layerCount; r += 1) {
    const prev = layers[r - 1] ?? [];
    const order = new Map(prev.map((id, i) => [id, i] as const));
    const cur = layers[r] ?? [];
    const score = (id: string, idx: number): number => {
      const ps = edgesIn
        .filter((e, i) => !back.has(i) && e.to === id && order.has(e.from))
        .map((e) => order.get(e.from) ?? 0);
      return ps.length ? ps.reduce((s, v) => s + v, 0) / ps.length : idx;
    };
    const keyed = cur.map((id, idx) => ({ id, idx, s: score(id, idx) }));
    keyed.sort((p, q) => p.s - q.s || p.idx - q.idx);
    layers[r] = keyed.map((k) => k.id);
  }

  const hasLabels = edgesIn.some((e) => e.label !== undefined);
  const maxLabelW = edgesIn.reduce((m, e) => Math.max(m, (e.label?.length ?? 0) * 7.4 + 12), 0);
  const rankGap = horizontal
    ? hasLabels
      ? Math.max(88, Math.ceil(maxLabelW + 24))
      : 48
    : hasLabels
      ? 64
      : 44;
  const crossOf = (id: string): number => (horizontal ? sizes.get(id)?.h ?? 0 : sizes.get(id)?.w ?? 0);
  const mainOf = (id: string): number => (horizontal ? sizes.get(id)?.w ?? 0 : sizes.get(id)?.h ?? 0);
  const layerCross = layers.map((l) => l.reduce((s, id) => s + crossOf(id), 0) + NODE_GAP * Math.max(0, l.length - 1));
  const crossMax = Math.max(...layerCross);

  const nodes = new Map<string, FlowNodeOut>();
  let main = MARGIN;
  layers.forEach((layer, li) => {
    const mainSize = Math.max(0, ...layer.map(mainOf));
    const mainC = main + mainSize / 2;
    let cross = MARGIN + (crossMax - (layerCross[li] ?? 0)) / 2;
    for (const id of layer) {
      const s = sizes.get(id);
      if (!s) continue;
      const crossC = cross + crossOf(id) / 2;
      nodes.set(id, {
        id,
        kind: s.kind,
        w: s.w,
        h: s.h,
        lines: s.lines,
        cx: r2(horizontal ? mainC : crossC),
        cy: r2(horizontal ? crossC : mainC),
      });
      cross += crossOf(id) + NODE_GAP;
    }
    main += mainSize + rankGap;
  });
  let outW = r2(horizontal ? main - rankGap + MARGIN : crossMax + 2 * MARGIN);
  let outH = r2(horizontal ? crossMax + 2 * MARGIN : main - rankGap + MARGIN);

  const edges: FlowEdgeOut[] = [];
  edgesIn.forEach((e, i) => {
    const f = nodes.get(e.from);
    const t = nodes.get(e.to);
    if (!f || !t) return;
    const isBack = back.has(i);
    const label = e.label;
    if (!isBack) {
      const [ax, ay] = boundary(f, t.cx, t.cy);
      const [bx, by] = boundary(t, f.cx, f.cy);
      edges.push({
        key: `${e.from}->${e.to}#${i}`, from: e.from, to: e.to,
        d: `M${ax} ${ay} L${bx} ${by}`,
        head: arrowHead(ax, ay, bx, by, 9, 4),
        labelX: r2((ax + bx) / 2), labelY: r2((ay + by) / 2),
        ...(label !== undefined ? { label } : {}), back: false,
      });
      return;
    }
    const mx = (f.cx + t.cx) / 2;
    const my = (f.cy + t.cy) / 2;
    const dx = t.cx - f.cx;
    const dy = t.cy - f.cy;
    const len = Math.hypot(dx, dy) || 1;
    let nx = -dy / len;
    let ny = dx / len;
    if (horizontal ? ny < 0 : nx < 0) {
      nx = -nx;
      ny = -ny;
    }
    const cx = r2(mx + nx * 70);
    const cy = r2(my + ny * 70);
    const [ax, ay] = boundary(f, cx, cy);
    const [bx, by] = boundary(t, cx, cy);
    outW = Math.max(outW, r2(cx + MARGIN));
    outH = Math.max(outH, r2(cy + MARGIN));
    edges.push({
      key: `${e.from}->${e.to}#${i}`, from: e.from, to: e.to,
      d: `M${ax} ${ay} Q${cx} ${cy} ${bx} ${by}`,
      head: arrowHead(cx, cy, bx, by, 9, 4),
      labelX: r2(0.25 * ax + 0.5 * cx + 0.25 * bx), labelY: r2(0.25 * ay + 0.5 * cy + 0.25 * by),
      ...(label !== undefined ? { label } : {}), back: true,
    });
  });

  return { width: outW, height: outH, direction, nodes: ids.flatMap((id) => nodes.get(id) ?? []), edges };
}
