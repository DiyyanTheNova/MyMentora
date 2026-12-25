// @vitest-environment jsdom
// ---- Path: apps/web/test/pen-choreographer.test.ts ----
import { describe, expect, it } from "vitest";
import {
  PenChoreographer,
  buildSequentialTimeline,
  screenToCardLocal,
} from "../src/components/whiteboard/pen/PenChoreographer";

function mockRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  };
}

function makeFakeCard(scale = 1) {
  const cardEl = document.createElement("div");
  Object.defineProperty(cardEl, "offsetWidth", { value: 760 });
  Object.defineProperty(cardEl, "offsetHeight", { value: 500 });
  cardEl.getBoundingClientRect = () => mockRect(100, 50, 760 * scale, 500 * scale);

  const pencilEl = document.createElement("div");
  const dot = document.createElement("span");
  dot.setAttribute("data-pen-dot", "");
  const body = document.createElement("div");
  body.setAttribute("data-pen-body", "");
  pencilEl.appendChild(dot);
  pencilEl.appendChild(body);
  cardEl.appendChild(pencilEl);
  return { cardEl, pencilEl };
}

function makeStrokeableSvg(strokeCount: number): HTMLElement {
  const wrap = document.createElement("div");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (let i = 0; i < strokeCount; i += 1) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", `M 10 ${20 + i * 50} L 210 ${20 + i * 50}`);
    path.setAttribute("stroke", "#141722");
    path.setAttribute("fill", "#FDE047");
    Object.defineProperty(path, "getTotalLength", { value: () => 200 });
    Object.defineProperty(path, "getPointAtLength", { value: (d: number) => ({ x: 10 + d, y: 20 + i * 50 }) });
    Object.defineProperty(path, "getScreenCTM", {
      value: () => ({ a: 1, b: 0, c: 0, d: 1, e: 100, f: 50 }),
    });
    path.getBoundingClientRect = () => mockRect(110, 70 + i * 50, 200, 2);
    svg.appendChild(path);
  }
  wrap.appendChild(svg);
  return wrap;
}

describe("PenChoreographer", () => {
  it("maps zoomed screen coordinates into exact card-local space", () => {
    const { cardEl } = makeFakeCard(1.5);
    // screenX = 100 + 300*1.5 = 550, screenY = 50 + 120*1.5 = 230
    const pt = screenToCardLocal(550, 230, cardEl);
    expect(pt.x).toBeCloseTo(300, 5);
    expect(pt.y).toBeCloseTo(120, 5);
  });

  it("builds a strictly sequential non-overlapping queue with pen-lift travel arcs", () => {
    const { cardEl, pencilEl } = makeFakeCard(1);
    const svgWrap = makeStrokeableSvg(2);
    const textEl = document.createElement("p");
    textEl.textContent = "Hello world";
    textEl.getBoundingClientRect = () => mockRect(120, 220, 300, 28);
    cardEl.appendChild(svgWrap);
    cardEl.appendChild(textEl);

    const { tasks, totalDurationMs } = buildSequentialTimeline({
      cardEl,
      pencilEl,
      targets: [
        { el: svgWrap, kind: "svg" },
        { el: textEl, kind: "text" },
      ],
    });

    expect(tasks.length).toBeGreaterThanOrEqual(4); // 2 strokes + travel + text-line
    expect(totalDurationMs).toBeGreaterThan(0);
    for (let i = 1; i < tasks.length; i += 1) {
      expect(tasks[i]!.startMs).toBeGreaterThanOrEqual(tasks[i - 1]!.endMs);
    }
    expect(tasks.some((t) => t.kind === "travel")).toBe(true);
    expect(tasks.some((t) => t.kind === "stroke")).toBe(true);
    expect(tasks.some((t) => t.kind === "text-line")).toBe(true);
  });

  it("pre-hides strokes/text before frame 0 and flush() restores 100% completeness immediately", () => {
    const { cardEl, pencilEl } = makeFakeCard(1);
    const svgWrap = makeStrokeableSvg(2);
    const paths = Array.from(svgWrap.querySelectorAll("path"));
    const textEl = document.createElement("p");
    textEl.textContent = "Quadratic formula";
    textEl.getBoundingClientRect = () => mockRect(120, 220, 260, 28);
    cardEl.appendChild(svgWrap);
    cardEl.appendChild(textEl);

    const ch = new PenChoreographer();
    ch.start({ cardEl, pencilEl, targets: [{ el: svgWrap, kind: "svg" }, { el: textEl, kind: "text" }] }, { paused: true });

    // Pre-hidden (zero 1-frame flash)
    expect(Number(paths[0]!.style.strokeDashoffset)).toBe(200);
    expect(paths[0]!.style.fillOpacity).toBe("0");
    expect(textEl.style.clipPath.length).toBeGreaterThan(0);
    expect(pencilEl.style.opacity).toBe("1");

    // Instant flush snaps everything complete and hides pencil
    ch.flush();
    for (const p of paths) {
      expect(p.style.strokeDashoffset).toBe("");
      expect(p.style.strokeDasharray).toBe("");
      expect(p.style.fillOpacity).toBe("");
    }
    expect(textEl.style.clipPath).toBe("");
    expect(pencilEl.style.opacity).toBe("0");
    expect(ch.isActive).toBe(false);
  });
});
