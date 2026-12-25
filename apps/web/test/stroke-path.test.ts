// ---- Path: apps/web/test/stroke-path.test.ts ----
import { getStroke } from "perfect-freehand";
import { describe, expect, it } from "vitest";
import { outlineToPath, strokeToPath } from "../src/lib/overlay/stroke-path";

describe("stroke path", () => {
  it("returns an empty path for fewer than 4 points", () => {
    expect(outlineToPath([[0, 0], [1, 1], [2, 0]])).toBe("");
  });
  it("builds a closed quadratic path", () => {
    const d = outlineToPath([[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]);
    expect(d.startsWith("M0.00,0.00 Q")).toBe(true);
    expect(d.endsWith("Z")).toBe(true);
  });
  it("turns raw freehand points into a path", () => {
    const d = strokeToPath([[0, 0, 0.5], [10, 10, 0.5], [20, 5, 0.5], [30, 0, 0.5]]);
    expect(d.startsWith("M")).toBe(true);
  });
  it("leaves a visible dot for duplicated 1-point pen and highlighter taps", () => {
    const dotPts = [
      [50, 50, 0.5],
      [50.1, 50.1, 0.5],
    ];
    const penPath = outlineToPath(
      getStroke(dotPts, { size: 4, thinning: 0.55, smoothing: 0.6, streamline: 0.5, simulatePressure: true }),
    );
    const hlPath = outlineToPath(
      getStroke(dotPts, { size: 18, thinning: 0.1, smoothing: 0.6, streamline: 0.5, simulatePressure: true }),
    );
    expect(penPath.startsWith("M")).toBe(true);
    expect(hlPath.startsWith("M")).toBe(true);
  });
});
