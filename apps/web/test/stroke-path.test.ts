// ---- Path: apps/web/test/stroke-path.test.ts ----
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
});
