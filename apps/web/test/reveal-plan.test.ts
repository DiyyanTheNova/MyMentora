// ---- Path: apps/web/test/reveal-plan.test.ts ----
import { describe, expect, it } from "vitest";
import { advanceReveal, createRevealPlan, flushReveal } from "../src/lib/playback/reveal-plan";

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
    expect(flushReveal(p)).toBe(false);
  });
});
