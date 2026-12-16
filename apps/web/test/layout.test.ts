// ---- Path: apps/web/test/layout.test.ts ----
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CanvasActionSchema, SlideSchema } from "@tutor/shared";
import type { CanvasAction } from "@tutor/shared";
import { compileExpr, buildPlot, samplePolylines } from "../src/lib/layout/plot-config";
import { layoutVectorDiagram } from "../src/lib/layout/vector-layout";
import { layoutTimeline } from "../src/lib/layout/timeline-layout";
import { layoutFlowchart } from "../src/lib/layout/flowchart-layout";
import { layoutFractionModels } from "../src/lib/layout/fraction-layout";
import { layoutGeometry } from "../src/lib/layout/geometry-layout";
import { boardActions, planBoard } from "../src/lib/layout/board-state";
import { bucketWidth, makeMapper, niceTicks, MAX_BOARD_WIDTH, MIN_BOARD_WIDTH } from "../src/lib/layout/scale";
import { wrapText } from "../src/lib/layout/text";
import { roughLine } from "../src/lib/rough/draw";
import { seedFromId } from "../src/lib/rough/seed";
import { splitCaption } from "../src/lib/caption";
import { nextPointer, prevPointer } from "../src/lib/lesson-nav";

function act<T extends CanvasAction["type"]>(raw: unknown, type: T): Extract<CanvasAction, { type: T }> {
  const parsed = CanvasActionSchema.parse(raw);
  if (parsed.type !== type) throw new Error(`expected ${type}, got ${parsed.type}`);
  return parsed as Extract<CanvasAction, { type: T }>;
}
function must<T>(v: T | undefined | null): T {
  if (v === undefined || v === null) throw new Error("unexpected undefined");
  return v;
}

describe("scale helpers", () => {
  it("equal-aspect mapper keeps 1 unit of x = 1 unit of y", () => {
    const m = makeMapper({ min: -2, max: 6 }, { min: -1, max: 4 }, 600, 300, { l: 10, r: 10, t: 10, b: 10 }, true);
    expect(m.pxPerX).toBeCloseTo(m.pxPerY, 6);
    expect(m.y(4)).toBeLessThan(m.y(-1)); // y is inverted
  });
  it("niceTicks gives 1-2-5 steps and never -0", () => {
    expect(niceTicks(0, 10, 5)).toEqual([0, 2, 4, 6, 8, 10]);
    expect(niceTicks(-1, 1, 4).some((v) => Object.is(v, -0))).toBe(false);
  });
  it("bucketWidth clamps and buckets to 8", () => {
    expect(bucketWidth(5)).toBe(MIN_BOARD_WIDTH);
    expect(bucketWidth(5000)).toBe(MAX_BOARD_WIDTH);
    expect(bucketWidth(343)).toBe(336);
  });
  it("wrapText wraps and hard-breaks", () => {
    expect(wrapText("hello world foo", 8)).toEqual(["hello", "world", "foo"]);
    expect(wrapText("abcdefghij", 4)).toEqual(["abcd", "efgh", "ij"]);
  });
});

describe("safe expression evaluator", () => {
  const ev = (s: string, x: number): number => must(compileExpr(s))(x);
  it("evaluates polynomials, implicit multiplication, unary minus and right-assoc powers", () => {
    expect(ev("x^2 - 4", 3)).toBe(5);
    expect(ev("2x+1", 3)).toBe(7);
    expect(ev("-x^2", 3)).toBe(-9);
    expect(ev("(x+1)(x-1)", 3)).toBe(8);
    expect(ev("2^3^2", 0)).toBe(512);
    expect(ev("sin(pi/2)", 0)).toBeCloseTo(1, 10);
  });
  it("rejects anything outside the allow-list or malformed", () => {
    for (const bad of ["alert(1)", "x; y", "constructor", "sin", "x^^2", "x,y", "window", "__proto__"]) {
      expect(compileExpr(bad)).toBeNull();
    }
  });
  it("splits 1/x at the asymptote", () => {
    const lines = samplePolylines(must(compileExpr("1/x")), { min: -5, max: 5 }, { min: -10, max: 10 });
    expect(lines.length).toBeGreaterThanOrEqual(2);
    for (const line of lines) {
      expect(line.every((p) => p.x > 0) || line.every((p) => p.x < 0)).toBe(true);
    }
  });
});

describe("plot layout", () => {
  const plot = act({ type: "plot_function", id: "p1", functions: [{ expr: "x^2 - 4", label: "f" }], x_domain: { min: -5, max: 5 } }, "plot_function");
  it("is deterministic for the same input", () => {
    expect(JSON.stringify(buildPlot(plot, 600))).toBe(JSON.stringify(buildPlot(plot, 600)));
  });
  it("draws one curve and puts the axes inside the plot", () => {
    const L = buildPlot(plot, 600);
    expect(L.curves).toHaveLength(1);
    expect(must(L.curves[0]).d.startsWith("M")).toBe(true);
    expect(L.axisYAt).not.toBeNull();
  });
  it("skips (never evaluates) unsafe expressions", () => {
    const bad = act({ type: "plot_function", id: "p2", functions: [{ expr: "alert(1)" }], x_domain: { min: -1, max: 1 } }, "plot_function");
    const L = buildPlot(bad, 400);
    expect(L.skipped).toBe(1);
    expect(L.curves).toHaveLength(0);
  });
});

describe("vector layout", () => {
  const vec = act(
    {
      type: "draw_vector_diagram", id: "v1",
      space: { x_range: { min: -1, max: 5 }, y_range: { min: -1, max: 4 } },
      vectors: [{ id: "a", label: "a", to: { x: 4, y: 0 } }, { id: "b", label: "b", to: { x: 0, y: 3 } }],
      angles: [{ between: ["a", "b"], label: "90°" }],
    },
    "draw_vector_diagram",
  );
  for (const w of [343, 640, 1000]) {
    it(`keeps everything inside the box at ${w}px`, () => {
      const L = layoutVectorDiagram(vec, w);
      for (const v of L.vectors) {
        for (const n of [v.x1, v.x2]) {
          expect(n).toBeGreaterThanOrEqual(0);
          expect(n).toBeLessThanOrEqual(L.width);
        }
        for (const n of [v.y1, v.y2]) {
          expect(n).toBeGreaterThanOrEqual(0);
          expect(n).toBeLessThanOrEqual(L.height);
        }
        expect(v.head.split(" ")).toHaveLength(3);
      }
      expect(L.angles).toHaveLength(1);
    });
  }
  it("is deterministic", () => {
    expect(JSON.stringify(layoutVectorDiagram(vec, 500))).toBe(JSON.stringify(layoutVectorDiagram(vec, 500)));
  });
  it("de-collides collinear opposite vector labels on the same axis", () => {
    const col = act(
      {
        type: "draw_vector_diagram",
        id: "v_col",
        space: { x_range: { min: 0, max: 14 }, y_range: { min: -2, max: 2 }, show_axes: true, aspect: "equal" },
        vectors: [
          { id: "v1", label: "+5", from: { x: 7, y: 0 }, to: { x: 12, y: 0 }, ink: "emerald", line: "solid" },
          { id: "v2", label: "undo", from: { x: 12, y: 0 }, to: { x: 7, y: 0 }, ink: "coral", line: "dashed" },
        ],
        points: [],
        angles: [],
      },
      "draw_vector_diagram",
    );
    const L = layoutVectorDiagram(col, 600);
    const l1 = must(L.vectors[0]);
    const l2 = must(L.vectors[1]);
    expect(Math.abs(l1.labelY - l2.labelY)).toBeGreaterThanOrEqual(18);
  });
});

describe("timeline layout", () => {
  const tl = act(
    {
      type: "draw_timeline", id: "t1", orientation: "horizontal",
      events: [{ id: "e1", label: "Event one", date_label: "1900" }, { id: "e2", label: "Event two", date_label: "1950" }, { id: "e3", label: "Event three", date_label: "2000" }],
    },
    "draw_timeline",
  );
  it("falls back to vertical on narrow screens and stays horizontal on wide ones", () => {
    expect(layoutTimeline(tl, 343).orientation).toBe("vertical");
    expect(layoutTimeline(tl, 900).orientation).toBe("horizontal");
  });
  it("spaces events strictly in order", () => {
    const h = layoutTimeline(tl, 900).events.map((e) => e.x);
    expect(h[0]).toBeLessThan(must(h[1]));
    expect(must(h[1])).toBeLessThan(must(h[2]));
    const v = layoutTimeline(tl, 343).events.map((e) => e.y);
    expect(v[0]).toBeLessThan(must(v[1]));
    expect(must(v[1])).toBeLessThan(must(v[2]));
  });
});

describe("flowchart layout", () => {
  const chart = act(
    {
      type: "draw_flowchart", id: "fc1", direction: "LR",
      nodes: [{ id: "s", label: "Start", kind: "start_end" }, { id: "a", label: "Do a thing" }, { id: "b", label: "Is it done?", kind: "decision" }],
      edges: [{ from: "s", to: "a" }, { from: "a", to: "b" }, { from: "b", to: "a", label: "no" }],
    },
    "draw_flowchart",
  );
  it("forces TB below 480px and keeps LR on wide boards", () => {
    expect(layoutFlowchart(chart, 343).direction).toBe("TB");
    expect(layoutFlowchart(chart, 900).direction).toBe("LR");
  });
  it("ranks nodes along the main axis and flags the back edge", () => {
    const L = layoutFlowchart(chart, 343);
    const y = (id: string) => must(L.nodes.find((n) => n.id === id)).cy;
    expect(y("s")).toBeLessThan(y("a"));
    expect(y("a")).toBeLessThan(y("b"));
    expect(L.edges.filter((e) => e.back).map((e) => `${e.from}->${e.to}`)).toEqual(["b->a"]);
  });
  it("never overlaps nodes", () => {
    const L = layoutFlowchart(chart, 900);
    for (const p of L.nodes) {
      for (const q of L.nodes) {
        if (p.id >= q.id) continue;
        const overlapX = Math.abs(p.cx - q.cx) < (p.w + q.w) / 2;
        const overlapY = Math.abs(p.cy - q.cy) < (p.h + q.h) / 2;
        expect(overlapX && overlapY).toBe(false);
      }
    }
  });
  it("expands LR node spacing so labeled edges like Different never touch adjacent nodes", () => {
    const labeled = act(
      {
        type: "draw_flowchart",
        id: "fc_diff",
        direction: "LR",
        nodes: [
          { id: "n1", label: "Check", kind: "decision" },
          { id: "n2", label: "Use LCD = 4", kind: "process" },
        ],
        edges: [{ from: "n1", to: "n2", label: "Different" }],
      },
      "draw_flowchart",
    );
    const L = layoutFlowchart(labeled, 900);
    const a = must(L.nodes.find((n) => n.id === "n1"));
    const b = must(L.nodes.find((n) => n.id === "n2"));
    const horizontalGap = b.cx - b.w / 2 - (a.cx + a.w / 2);
    expect(horizontalGap).toBeGreaterThanOrEqual(88);
  });
  it("is deterministic", () => {
    expect(JSON.stringify(layoutFlowchart(chart, 600))).toBe(JSON.stringify(layoutFlowchart(chart, 600)));
  });
});

describe("fraction layout", () => {
  it("cuts a circle into d slices and fills n of them with no dashed lines", () => {
    const f = act({ type: "draw_fraction_model", id: "f1", models: [{ id: "m1", numerator: 3, denominator: 4 }] }, "draw_fraction_model");
    const m = must(layoutFractionModels(f, 343).models[0]);
    expect(m.slices).toHaveLength(4);
    expect(m.slices.filter((s) => s.filled)).toHaveLength(3);
    expect(m.solid).toHaveLength(4);
    expect(m.dashed).toHaveLength(0);
  });
  it("draws re-cuts dashed (equivalent fractions)", () => {
    const f = act({ type: "draw_fraction_model", id: "f2", models: [{ id: "m1", numerator: 1, denominator: 2, recut_denominator: 4 }] }, "draw_fraction_model");
    const m = must(layoutFractionModels(f, 343).models[0]);
    expect(m.solid).toHaveLength(2);
    expect(m.dashed).toHaveLength(2);
    expect(m.fracLabel).toBe("1/2 = 2/4");
    const whole = act({ type: "draw_fraction_model", id: "f3", models: [{ id: "m1", numerator: 1, denominator: 1, recut_denominator: 2 }] }, "draw_fraction_model");
    expect(must(layoutFractionModels(whole, 343).models[0]).dashed).toHaveLength(2);
  });
  it("supports bars and multiple models", () => {
    const f = act(
      { type: "draw_fraction_model", id: "f4", shape: "bar", models: [{ id: "a", numerator: 1, denominator: 2 }, { id: "b", numerator: 2, denominator: 4 }] },
      "draw_fraction_model",
    );
    const L = layoutFractionModels(f, 500);
    expect(L.models).toHaveLength(2);
    expect(must(L.models[0]).rect).not.toBeNull();
    expect(must(L.models[1]).rect).not.toBeNull();
  });
});

describe("geometry layout", () => {
  const geo = act(
    {
      type: "draw_geometry", id: "g1",
      space: { x_range: { min: 0, max: 5 }, y_range: { min: 0, max: 4 } },
      points: [{ id: "a", pos: { x: 0, y: 0 }, label: "A" }, { id: "b", pos: { x: 4, y: 0 }, label: "B" }, { id: "c", pos: { x: 0, y: 3 }, label: "C" }],
      segments: [{ id: "ab", from: "a", to: "b" }, { id: "bc", from: "b", to: "c" }, { id: "ca", from: "c", to: "a" }],
      right_angles: [{ at: "a", between: ["b", "c"] }],
    },
    "draw_geometry",
  );
  it("maps points inside the box and builds the right-angle mark", () => {
    for (const w of [343, 640]) {
      const L = layoutGeometry(geo, w);
      for (const p of L.points) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(L.width);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(L.height);
      }
      expect(L.segments).toHaveLength(3);
      expect(must(L.marks[0]).kind).toBe("right_angle");
      expect(must(must(L.marks[0]).paths[0]).split("L")).toHaveLength(3);
    }
  });
  it("is deterministic", () => {
    expect(JSON.stringify(layoutGeometry(geo, 500))).toBe(JSON.stringify(layoutGeometry(geo, 500)));
  });
});

describe("board state & slot planner", () => {
  const slide = SlideSchema.parse({
    id: "s1", title: "T",
    steps: [
      { id: "s1_t1", speech_text: "One.", canvas_actions: [{ type: "write_text", id: "a1", text: "Hi", style: "body" }] },
      {
        id: "s1_t2", speech_text: "Two.",
        canvas_actions: [
          { type: "write_text", id: "a2", text: "There", style: "body" },
          { type: "source_citation", id: "a3", page: 2 },
        ],
      },
    ],
  });
  it("shows earlier steps fully and the current step only as revealed", () => {
    expect(boardActions(slide, 0).map((a) => a.id)).toEqual(["a1"]);
    expect(boardActions(slide, 1).map((a) => a.id)).toEqual(["a1", "a2", "a3"]);
    expect(boardActions(slide, 1, new Set(["a2"])).map((a) => a.id)).toEqual(["a1", "a2"]);
  });
  it("groups consecutive citations, attaches annotations to earlier slots, drops unknown targets", () => {
    const actions = [
      act({ type: "write_text", id: "t1", text: "Hello", style: "body" }, "write_text"),
      act({ type: "render_latex", id: "l1", latex: "x^2" }, "render_latex"),
      act({ type: "annotate_target", id: "n1", target_id: "t1", kind: "highlight" }, "annotate_target"),
      act({ type: "annotate_target", id: "n2", target_id: "zzz", kind: "circle" }, "annotate_target"),
      act({ type: "source_citation", id: "c1", page: 2 }, "source_citation"),
      act({ type: "source_citation", id: "c2", page: 3 }, "source_citation"),
    ];
    const plan = planBoard(actions);
    expect(plan.slots.map((s) => s.kind)).toEqual(["action", "action", "citations"]);
    expect(plan.annotations.get("t1")).toHaveLength(1);
    expect(plan.annotations.size).toBe(1);
  });
});

describe("rough seeding, captions, navigation", () => {
  it("rough paths are deterministic per seed and differ across seeds", () => {
    const s = seedFromId("action_1", "axes");
    expect(s).toBeGreaterThanOrEqual(1);
    expect(roughLine(s, 0, 0, 100, 50)).toBe(roughLine(s, 0, 0, 100, 50));
    expect(roughLine(s, 0, 0, 100, 50)).not.toBe(roughLine(seedFromId("action_2", "axes"), 0, 0, 100, 50));
  });
  it("splitCaption rounds to a word boundary", () => {
    expect(splitCaption("hello brave world", 0)).toEqual({ spoken: "", rest: "hello brave world" });
    expect(splitCaption("hello brave world", 0.1)).toEqual({ spoken: "hello", rest: " brave world" });
    expect(splitCaption("hello brave world", 1)).toEqual({ spoken: "hello brave world", rest: "" });
  });
  it("walks pointers across steps and slides", () => {
    const p = { slides: [{ steps: [1, 2] }, { steps: [1] }] };
    expect(nextPointer(p, { slide_index: 0, step_index: 0 })).toEqual({ slide_index: 0, step_index: 1 });
    expect(nextPointer(p, { slide_index: 0, step_index: 1 })).toEqual({ slide_index: 1, step_index: 0 });
    expect(nextPointer(p, { slide_index: 1, step_index: 0 })).toBeNull();
    expect(prevPointer(p, { slide_index: 1, step_index: 0 })).toEqual({ slide_index: 0, step_index: 1 });
    expect(prevPointer(p, { slide_index: 0, step_index: 0 })).toBeNull();
  });
});

describe("D8 determinism gate", () => {
  it("no Math.random in whiteboard, layout or rough code", () => {
    const root = fileURLToPath(new URL("../src", import.meta.url));
    const dirs = [join(root, "components", "whiteboard"), join(root, "lib", "layout"), join(root, "lib", "rough")];
    const walk = (d: string): string[] =>
      readdirSync(d).flatMap((n) => {
        const p = join(d, n);
        return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
      });
    const offenders = dirs.flatMap(walk).filter((f) => readFileSync(f, "utf8").includes("Math.random"));
    expect(offenders).toEqual([]);
  });
});
