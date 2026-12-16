// ---- Path: /packages/shared/test/fixtures.test.ts ----
import { describe, expect, it } from "vitest";
import { GOLDEN_LESSONS, PublicLessonProtocolSchema, SAMPLE_LESSONS, goldenFor } from "../src";

describe("golden and sample fixtures", () => {
  it("validates every golden lesson against PublicLessonProtocolSchema", () => {
    for (const mode of ["topic_explainer", "socratic_helper", "exam_prep"] as const) {
      const lesson = goldenFor(mode);
      expect(lesson).toBe(GOLDEN_LESSONS[mode]);
      expect(PublicLessonProtocolSchema.safeParse(lesson).success).toBe(true);
      expect(JSON.stringify(lesson)).not.toContain("teacher_notes");
      expect(JSON.stringify(lesson)).not.toContain("worked_solution");
    }
  });

  it("includes all non-citation canvas action types across the three goldens and non-empty samples", () => {
    const types = new Set(
      Object.values(GOLDEN_LESSONS).flatMap((l) =>
        l.slides.flatMap((s) => s.steps.flatMap((st) => st.canvas_actions.map((a) => a.type))),
      ),
    );
    expect(types.size).toBeGreaterThanOrEqual(11);
    expect(SAMPLE_LESSONS.length).toBeGreaterThanOrEqual(4);
  });
});
