// ---- Path: apps/web/src/components/whiteboard/pen/PenChoreographer.ts ----
// Pure 60fps ref-driven single-hand pen choreographer.
// ZERO React setState inside requestAnimationFrame: mutates ONLY DOM refs directly.

export type Point2D = { x: number; y: number };

export type PenTargets = {
  cardEl: HTMLElement;
  pencilEl: HTMLElement;
  targets: Array<{ el: HTMLElement; kind: "svg" | "text" }>;
};

type SavedSvgState = {
  strokeDasharray: string;
  strokeDashoffset: string;
  fillOpacity: string;
  opacity: string;
};

type StrokeTask = {
  kind: "stroke";
  el: SVGGeometryElement;
  len: number;
  startPt: Point2D;
  endPt: Point2D;
  saved: SavedSvgState;
  hasFill: boolean;
  targetFillOpacity: number;
  startMs: number;
  endMs: number;
  fillFadeEndMs: number;
};

type TextLineTask = {
  kind: "text-line";
  el: HTMLElement;
  lineIndex: number;
  lineCount: number;
  lineLeft: number;
  lineTop: number;
  lineWidth: number;
  lineHeight: number;
  startPt: Point2D;
  endPt: Point2D;
  origClipPath: string;
  origWillChange: string;
  startMs: number;
  endMs: number;
};

type TravelTask = {
  kind: "travel";
  from: Point2D;
  to: Point2D;
  startMs: number;
  endMs: number;
};

export type PenTimelineTask = StrokeTask | TextLineTask | TravelTask;

const FILL_FADE_MS = 160;
const BASE_STEP_DURATION_MS = 2600;
const MIN_TRAVEL_MS = 70;
const MAX_TRAVEL_MS = 130;

export function screenToCardLocal(
  screenX: number,
  screenY: number,
  cardEl: Pick<HTMLElement, "getBoundingClientRect" | "offsetWidth" | "offsetHeight">,
): Point2D {
  const cardRect = cardEl.getBoundingClientRect();
  const scaleX = cardEl.offsetWidth > 0 ? cardRect.width / cardEl.offsetWidth || 1 : 1;
  const scaleY = cardEl.offsetHeight > 0 ? cardRect.height / cardEl.offsetHeight || 1 : 1;
  return {
    x: (screenX - cardRect.left) / scaleX,
    y: (screenY - cardRect.top) / scaleY,
  };
}

function cubicEaseInOut(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function svgPointToCardLocal(el: SVGGeometryElement, dist: number, cardEl: HTMLElement): Point2D | null {
  try {
    if (typeof el.getPointAtLength !== "function" || typeof el.getScreenCTM !== "function") return null;
    const pt = el.getPointAtLength(dist);
    const ctm = el.getScreenCTM();
    if (!ctm) return null;
    const sx = pt.x * ctm.a + pt.y * ctm.c + ctm.e;
    const sy = pt.x * ctm.b + pt.y * ctm.d + ctm.f;
    return screenToCardLocal(sx, sy, cardEl);
  } catch {
    return null;
  }
}

function elementCenterLocal(el: Element, cardEl: HTMLElement): Point2D {
  const r = el.getBoundingClientRect();
  return screenToCardLocal(r.left + r.width / 2, r.top + r.height / 2, cardEl);
}

function readStrokeableSvgPrimitives(root: HTMLElement, cardEl: HTMLElement): Array<{
  el: SVGGeometryElement;
  len: number;
  startPt: Point2D;
  endPt: Point2D;
  saved: SavedSvgState;
  hasFill: boolean;
  targetFillOpacity: number;
}> {
  const nodes = root.querySelectorAll<SVGGeometryElement>(
    "svg path, svg line, svg polyline, svg polygon, svg circle, svg ellipse, svg rect",
  );
  const items: Array<{
    el: SVGGeometryElement;
    len: number;
    startPt: Point2D;
    endPt: Point2D;
    saved: SavedSvgState;
    hasFill: boolean;
    targetFillOpacity: number;
    sortY: number;
    sortX: number;
  }> = [];

  nodes.forEach((el) => {
    if (el.closest("defs, clipPath, marker")) return;
    if (typeof el.getTotalLength !== "function") return;
    const strokeAttr = (el.getAttribute("stroke") ?? el.style.stroke ?? "").trim().toLowerCase();
    const fillAttr = (el.getAttribute("fill") ?? el.style.fill ?? "").trim().toLowerCase();
    const hasStroke = Boolean(strokeAttr && strokeAttr !== "none" && strokeAttr !== "transparent");
    const hasFill = Boolean(fillAttr && fillAttr !== "none" && fillAttr !== "transparent");
    if (!hasStroke) return;

    let len = 0;
    try {
      len = el.getTotalLength();
    } catch {
      return;
    }
    if (!Number.isFinite(len) || len <= 1.5) return;

    // Skip outer transparent/card background framing rects that cover most of the SVG canvas.
    const svg = el.closest("svg");
    if (el.tagName.toLowerCase() === "rect" && svg) {
      const sr = svg.getBoundingClientRect();
      const er = el.getBoundingClientRect();
      if (sr.width > 0 && sr.height > 0 && er.width >= sr.width * 0.9 && er.height >= sr.height * 0.9) {
        return;
      }
    }

    const startPt = svgPointToCardLocal(el, 0, cardEl) ?? elementCenterLocal(el, cardEl);
    const endPt = svgPointToCardLocal(el, len, cardEl) ?? startPt;
    const rawFillOp = el.style.fillOpacity || el.getAttribute("fill-opacity") || "1";
    const parsedFillOp = Number.parseFloat(rawFillOp);
    const targetFillOpacity = Number.isFinite(parsedFillOp) ? Math.min(1, Math.max(0, parsedFillOp)) : 1;

    items.push({
      el,
      len,
      startPt,
      endPt,
      saved: {
        strokeDasharray: el.style.strokeDasharray,
        strokeDashoffset: el.style.strokeDashoffset,
        fillOpacity: el.style.fillOpacity,
        opacity: el.style.opacity,
      },
      hasFill,
      targetFillOpacity,
      // Bucket rows softly so strokes flow naturally top-to-bottom, left-to-right.
      sortY: Math.round(startPt.y / 28) * 28,
      sortX: startPt.x,
    });
  });

  items.sort((a, b) => a.sortY - b.sortY || a.sortX - b.sortX);
  return items.map((item) => ({
    el: item.el,
    len: item.len,
    startPt: item.startPt,
    endPt: item.endPt,
    saved: item.saved,
    hasFill: item.hasFill,
    targetFillOpacity: item.targetFillOpacity,
  }));
}

function measureLineBands(el: HTMLElement, cardEl: HTMLElement): Array<{
  left: number;
  top: number;
  width: number;
  height: number;
}> {
  const r = el.getBoundingClientRect();
  const topLeft = screenToCardLocal(r.left, r.top, cardEl);
  const botRight = screenToCardLocal(r.right, r.bottom, cardEl);
  const w = Math.max(12, botRight.x - topLeft.x);
  const h = Math.max(20, botRight.y - topLeft.y);

  const computed = typeof window !== "undefined" ? window.getComputedStyle(el).lineHeight : "28";
  const parsedLineH = Number.parseFloat(computed);
  const approxLineH = Number.isFinite(parsedLineH) && parsedLineH >= 16 ? parsedLineH : 30;
  const lineCount = Math.max(1, Math.min(8, Math.round(h / approxLineH)));
  const bandH = h / lineCount;

  const bands: Array<{ left: number; top: number; width: number; height: number }> = [];
  for (let i = 0; i < lineCount; i += 1) {
    bands.push({
      left: topLeft.x,
      top: topLeft.y + i * bandH,
      width: w,
      height: bandH,
    });
  }
  return bands;
}

function buildTextRevealClip(lineIndex: number, lineCount: number, rowProgress: number): string {
  if (lineCount <= 1) {
    const rightInset = Math.max(0, 100 - rowProgress * 100).toFixed(2);
    return `inset(0 ${rightInset}% 0 0)`;
  }
  const topPct = ((lineIndex / lineCount) * 100).toFixed(2);
  const botPct = (((lineIndex + 1) / lineCount) * 100).toFixed(2);
  const rightPct = (Math.min(1, Math.max(0, rowProgress)) * 100).toFixed(2);
  // Staircase clip keeps all prior lines 100% revealed while writing ONLY the current line left→right.
  return `polygon(0% 0%, 100% 0%, 100% ${topPct}%, ${rightPct}% ${topPct}%, ${rightPct}% ${botPct}%, 0% ${botPct}%)`;
}

function travelDurationMs(from: Point2D, to: Point2D): number {
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  return Math.round(Math.min(MAX_TRAVEL_MS, Math.max(MIN_TRAVEL_MS, 65 + dist * 0.18)));
}

/**
 * Single-hand sequential timeline builder (exported for unit tests).
 * Never overlaps two drawing tasks — inserts smooth 70ms–130ms pen-lift travel arcs between them.
 */
export function buildSequentialTimeline(input: PenTargets, totalDurationMs = BASE_STEP_DURATION_MS): {
  tasks: PenTimelineTask[];
  totalDurationMs: number;
} {
  type RawItem =
    | { kind: "stroke"; data: ReturnType<typeof readStrokeableSvgPrimitives>[number]; weight: number }
    | {
        kind: "text-line";
        el: HTMLElement;
        lineIndex: number;
        lineCount: number;
        band: { left: number; top: number; width: number; height: number };
        origClipPath: string;
        origWillChange: string;
        weight: number;
      };

  const raw: RawItem[] = [];
  for (const target of input.targets) {
    if (target.kind === "svg") {
      const prims = readStrokeableSvgPrimitives(target.el, input.cardEl);
      for (const p of prims) {
        raw.push({ kind: "stroke", data: p, weight: Math.max(40, Math.min(480, p.len)) });
      }
    } else {
      // Split multi-line KaTeX blocks and text blocks into horizontal visual lines.
      const katexLines = target.el.querySelectorAll<HTMLElement>(".katex-html > .base");
      const textRoot = target.el;
      const bands = measureLineBands(
        katexLines.length > 0 ? textRoot : textRoot,
        input.cardEl,
      );
      const origClipPath = textRoot.style.clipPath;
      const origWillChange = textRoot.style.willChange;
      for (let i = 0; i < bands.length; i += 1) {
        const band = bands[i]!;
        raw.push({
          kind: "text-line",
          el: textRoot,
          lineIndex: i,
          lineCount: bands.length,
          band,
          origClipPath,
          origWillChange,
          weight: Math.max(120, Math.min(420, band.width * 0.6)),
        });
      }
    }
  }

  if (raw.length === 0) {
    return { tasks: [], totalDurationMs: 0 };
  }

  const totalWeight = raw.reduce((sum, r) => sum + r.weight, 0);
  const drawBudgetMs = Math.max(900, Math.min(4200, totalDurationMs));
  const tasks: PenTimelineTask[] = [];
  let cursorMs = 0;
  let lastEndPt: Point2D | null = null;

  for (const item of raw) {
    const startPt: Point2D =
      item.kind === "stroke"
        ? item.data.startPt
        : { x: item.band.left, y: item.band.top + item.band.height * 0.62 };
    const endPt: Point2D =
      item.kind === "stroke"
        ? item.data.endPt
        : { x: item.band.left + item.band.width, y: item.band.top + item.band.height * 0.62 };

    if (lastEndPt) {
      const dist = Math.hypot(startPt.x - lastEndPt.x, startPt.y - lastEndPt.y);
      if (dist > 6) {
        const tDur = travelDurationMs(lastEndPt, startPt);
        tasks.push({
          kind: "travel",
          from: lastEndPt,
          to: startPt,
          startMs: cursorMs,
          endMs: cursorMs + tDur,
        });
        cursorMs += tDur;
      }
    }

    const durMs = Math.max(85, Math.round((item.weight / totalWeight) * drawBudgetMs));
    const startMs = cursorMs;
    const endMs = cursorMs + durMs;
    cursorMs = endMs;

    if (item.kind === "stroke") {
      tasks.push({
        kind: "stroke",
        el: item.data.el,
        len: item.data.len,
        startPt,
        endPt,
        saved: item.data.saved,
        hasFill: item.data.hasFill,
        targetFillOpacity: item.data.targetFillOpacity,
        startMs,
        endMs,
        fillFadeEndMs: endMs + FILL_FADE_MS,
      });
    } else {
      tasks.push({
        kind: "text-line",
        el: item.el,
        lineIndex: item.lineIndex,
        lineCount: item.lineCount,
        lineLeft: item.band.left,
        lineTop: item.band.top,
        lineWidth: item.band.width,
        lineHeight: item.band.height,
        startPt,
        endPt,
        origClipPath: item.origClipPath,
        origWillChange: item.origWillChange,
        startMs,
        endMs,
      });
    }

    lastEndPt = endPt;
  }

  return { tasks, totalDurationMs: cursorMs };
}

/**
 * Controller that owns ONE `requestAnimationFrame` loop and mutates DOM refs exclusively.
 * - `pause()` freezes the clock mid-stroke; `resume()` continues seamlessly.
 * - `setRate(0.8..1.5)` scales draw speed proportionally.
 * - `flush()` snaps every stroke/fill/text line to 100% complete and hides the pencil instantly.
 */
export class PenChoreographer {
  private cardEl: HTMLElement | null = null;
  private pencilEl: HTMLElement | null = null;
  private penBodyEl: HTMLElement | null = null;
  private penDotEl: HTMLElement | null = null;
  private tasks: PenTimelineTask[] = [];
  private totalDurationMs = 0;
  private elapsedMs = 0;
  private rate = 1;
  private paused = false;
  private rafId: number | null = null;
  private lastTs = 0;
  private active = false;

  get timeline(): readonly PenTimelineTask[] {
    return this.tasks;
  }

  get durationMs(): number {
    return this.totalDurationMs;
  }

  get isActive(): boolean {
    return this.active;
  }

  /** Build the sequential queue and pre-hide all strokes/text synchronously before paint (zero flash). */
  start(input: PenTargets, opts?: { rate?: number | undefined; paused?: boolean | undefined; durationMs?: number | undefined }): void {
    this.flush();
    this.cardEl = input.cardEl;
    this.pencilEl = input.pencilEl;
    this.penBodyEl = input.pencilEl.querySelector<HTMLElement>("[data-pen-body]");
    this.penDotEl = input.pencilEl.querySelector<HTMLElement>("[data-pen-dot]");
    this.rate = Math.max(0.8, Math.min(1.5, opts?.rate ?? 1));
    this.paused = opts?.paused === true;

    const built = buildSequentialTimeline(input, opts?.durationMs ?? BASE_STEP_DURATION_MS);
    this.tasks = built.tasks;
    this.totalDurationMs = built.totalDurationMs;
    this.elapsedMs = 0;

    if (this.tasks.length === 0) {
      this.hidePencil();
      return;
    }

    // Pre-hide every element BEFORE the first rAF paint so there is ZERO 1-frame flash.
    const seenTextEls = new Set<HTMLElement>();
    for (const task of this.tasks) {
      if (task.kind === "stroke") {
        task.el.style.strokeDasharray = `${task.len} ${task.len}`;
        task.el.style.strokeDashoffset = `${task.len}`;
        task.el.style.opacity = "1";
        if (task.hasFill) task.el.style.fillOpacity = "0";
      } else if (task.kind === "text-line" && !seenTextEls.has(task.el)) {
        seenTextEls.add(task.el);
        task.el.style.willChange = "clip-path";
        task.el.style.clipPath = buildTextRevealClip(0, task.lineCount, 0);
      }
    }

    this.active = true;
    this.applyAt(0);
    if (!this.paused) this.scheduleLoop();
  }

  /** Advance directly to a known elapsed time or test frame (does not trigger React setState). */
  renderAtMs(ms: number): void {
    this.elapsedMs = Math.max(0, Math.min(this.totalDurationMs + FILL_FADE_MS, ms));
    this.applyAt(this.elapsedMs);
  }

  setPaused(nextPaused: boolean): void {
    if (this.paused === nextPaused) return;
    this.paused = nextPaused;
    if (!this.active) return;
    if (this.paused) {
      this.cancelLoop();
      if (this.penDotEl) this.penDotEl.style.opacity = "0.35";
    } else {
      this.lastTs = performance.now();
      this.scheduleLoop();
    }
  }

  setRate(nextRate: number): void {
    this.rate = Math.max(0.8, Math.min(1.5, nextRate));
  }

  /** Instantly snap every stroke, fill, and text line to 100% complete and hide the pencil cleanly. */
  flush(): void {
    this.cancelLoop();
    const restoredText = new Set<HTMLElement>();
    for (const task of this.tasks) {
      if (task.kind === "stroke") {
        task.el.style.strokeDasharray = task.saved.strokeDasharray;
        task.el.style.strokeDashoffset = task.saved.strokeDashoffset;
        task.el.style.fillOpacity = task.saved.fillOpacity;
        task.el.style.opacity = task.saved.opacity;
      } else if (task.kind === "text-line" && !restoredText.has(task.el)) {
        restoredText.add(task.el);
        task.el.style.clipPath = task.origClipPath;
        task.el.style.willChange = task.origWillChange;
      }
    }
    this.tasks = [];
    this.totalDurationMs = 0;
    this.elapsedMs = 0;
    this.active = false;
    this.hidePencil();
  }

  destroy(): void {
    this.flush();
    this.cardEl = null;
    this.pencilEl = null;
    this.penBodyEl = null;
    this.penDotEl = null;
  }

  private scheduleLoop(): void {
    if (this.rafId !== null || typeof window === "undefined") return;
    this.lastTs = performance.now();
    const tick = (now: number) => {
      this.rafId = null;
      if (!this.active || this.paused) return;
      const dt = Math.min(50, Math.max(1, now - this.lastTs));
      this.lastTs = now;
      this.elapsedMs += dt * this.rate;
      this.applyAt(this.elapsedMs);
      if (this.elapsedMs >= this.totalDurationMs + FILL_FADE_MS) {
        this.flush();
        return;
      }
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private cancelLoop(): void {
    if (this.rafId !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private hidePencil(): void {
    if (this.pencilEl) {
      this.pencilEl.style.opacity = "0";
    }
  }

  private positionPencil(pt: Point2D, opts: { lift: number; tiltDeg: number; dotOpacity: number }): void {
    if (!this.pencilEl) return;
    const scale = 1 + 0.07 * opts.lift;
    const liftY = -8 * opts.lift;
    this.pencilEl.style.opacity = "1";
    this.pencilEl.style.transform = `translate3d(${pt.x.toFixed(2)}px, ${(pt.y + liftY).toFixed(2)}px, 0) scale(${scale.toFixed(3)})`;
    if (this.penBodyEl) {
      this.penBodyEl.style.transform = `rotate(${(-35 + opts.tiltDeg).toFixed(2)}deg)`;
    }
    if (this.penDotEl) {
      this.penDotEl.style.opacity = opts.dotOpacity.toFixed(2);
    }
  }

  private applyAt(ms: number): void {
    if (!this.cardEl) return;

    let penPos: { pt: Point2D; lift: number; tiltDeg: number; dotOpacity: number } | null = null;
    const latestTextState = new Map<HTMLElement, { lineIndex: number; lineCount: number; progress: number; done: boolean }>();

    for (const task of this.tasks) {
      if (task.kind === "stroke") {
        if (ms < task.startMs) {
          task.el.style.strokeDashoffset = `${task.len}`;
          if (task.hasFill) task.el.style.fillOpacity = "0";
        } else if (ms >= task.endMs) {
          task.el.style.strokeDashoffset = "0";
          if (task.hasFill) {
            const fadeT = Math.min(1, (ms - task.endMs) / FILL_FADE_MS);
            task.el.style.fillOpacity = (task.targetFillOpacity * fadeT).toFixed(3);
          }
        } else {
          const span = Math.max(1, task.endMs - task.startMs);
          const p = (ms - task.startMs) / span;
          const drawn = p * task.len;
          task.el.style.strokeDashoffset = `${(task.len - drawn).toFixed(2)}`;
          if (task.hasFill) task.el.style.fillOpacity = "0";

          const pt = svgPointToCardLocal(task.el, drawn, this.cardEl) ?? task.startPt;
          const tilt = Math.sin(p * Math.PI * 3) * 2.5;
          penPos = { pt, lift: 0, tiltDeg: tilt, dotOpacity: this.paused ? 0.35 : 0.85 };
        }
      } else if (task.kind === "travel") {
        if (ms >= task.startMs && ms < task.endMs) {
          const span = Math.max(1, task.endMs - task.startMs);
          const rawT = (ms - task.startMs) / span;
          const eased = cubicEaseInOut(rawT);
          const pt: Point2D = {
            x: task.from.x + (task.to.x - task.from.x) * eased,
            y: task.from.y + (task.to.y - task.from.y) * eased,
          };
          const lift = Math.sin(rawT * Math.PI);
          penPos = { pt, lift, tiltDeg: -4 * lift, dotOpacity: (this.paused ? 0.35 : 0.85) * (1 - lift) };
        }
      } else {
        // Text line task
        if (ms >= task.endMs) {
          latestTextState.set(task.el, {
            lineIndex: task.lineIndex,
            lineCount: task.lineCount,
            progress: 1,
            done: task.lineIndex === task.lineCount - 1,
          });
        } else if (ms >= task.startMs) {
          const span = Math.max(1, task.endMs - task.startMs);
          const p = (ms - task.startMs) / span;
          latestTextState.set(task.el, {
            lineIndex: task.lineIndex,
            lineCount: task.lineCount,
            progress: p,
            done: false,
          });
          // Organic nib micro-oscillation and ±3° wrist tilt while writing left-to-right.
          const wobbleY = Math.sin(p * task.lineWidth * 0.22) * 2.2;
          const tiltDeg = Math.sin(p * task.lineWidth * 0.14) * 3;
          penPos = {
            pt: {
              x: task.lineLeft + task.lineWidth * p,
              y: task.lineTop + task.lineHeight * 0.62 + wobbleY,
            },
            lift: 0,
            tiltDeg,
            dotOpacity: this.paused ? 0.35 : 0.85,
          };
        }
      }
    }

    for (const [el, st] of latestTextState.entries()) {
      if (st.done) {
        el.style.clipPath = "";
        el.style.willChange = "";
      } else {
        el.style.clipPath = buildTextRevealClip(st.lineIndex, st.lineCount, st.progress);
      }
    }

    if (penPos) {
      this.positionPencil(penPos.pt, penPos);
    } else if (ms >= this.totalDurationMs) {
      this.hidePencil();
    }
  }
}
