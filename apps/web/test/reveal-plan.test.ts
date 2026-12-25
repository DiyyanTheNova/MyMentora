// ---- Path: apps/web/test/reveal-plan.test.ts ----
import { describe, expect, it } from "vitest";
import {
  advanceReveal,
  computeActionLocalProgress,
  computeActionRevealWindows,
  createRevealPlan,
  flushReveal,
} from "../src/lib/playback/reveal-plan";

describe("reveal plan", () => {
  const actions = [{ id: "a", at: 0.2 }, { id: "b", at: 0.5 }, { id: "c" }];

  it("treats a missing `at` as 0 and reveals it immediately", () => {
    const p = createRevealPlan("k", actions);
    expect([...p.shown]).toEqual(["c"]);
  });
  it("reveals by progress and ignores regressing samples", () => {
    const p = createRevealPlan("k", actions);
    expect(advanceReveal(p, 0.3)).toBe(true);
    expect(p.shown.has("a")).toBe(true);
    expect(p.shown.has("b")).toBe(false);
    expect(advanceReveal(p, 0.1)).toBe(false);
    expect(p.progress).toBe(0.3);
  });
  it("flush reveals everything remaining and is idempotent (R-04)", () => {
    const p = createRevealPlan("k", actions);
    expect(flushReveal(p)).toBe(true);
    expect(p.shown.size).toBe(3);
    expect(p.progress).toBe(1);
    expect(flushReveal(p)).toBe(false);
  });
  it("partitions action reveal windows monotonically and splits duplicate `at` values", () => {
    const windows = computeActionRevealWindows([
      { id: "a", at: 0 },
      { id: "b", at: 0 },
      { id: "c", at: 0.6 },
    ]);
    expect(windows).toEqual([
      { id: "a", start: 0, end: 0.3 },
      { id: "b", start: 0.3, end: 0.6 },
      { id: "c", start: 0.6, end: 1 },
    ]);
    expect(computeActionLocalProgress(windows[0]!, 0.15)).toBeCloseTo(0.5, 5);
    expect(computeActionLocalProgress(windows[1]!, 0.15)).toBe(0);
    expect(computeActionLocalProgress(windows[0]!, 0.6)).toBe(1);
    expect(computeActionLocalProgress(windows[2]!, 1)).toBe(1);
  });
});
