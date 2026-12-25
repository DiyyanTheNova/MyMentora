// ---- Path: apps/web/src/lib/routes/lesson-route.test.ts ----
import { DEMO_CATALOG, DEMO_SLUG_VALUES, SAMPLE_LESSONS } from "@tutor/shared";
import { describe, expect, it } from "vitest";
import { buildDemoLessonHref, resolveLessonPageId } from "./lesson-route";

describe("lesson-route resolution (zero 404 for demos)", () => {
  it("resolves every single one of the 15 demo slugs directly and with demo- prefix", () => {
    expect(DEMO_CATALOG.length).toBe(15);
    expect(DEMO_SLUG_VALUES.length).toBe(15);

    for (const item of DEMO_CATALOG) {
      const direct = resolveLessonPageId(item.slug);
      expect(direct).toEqual({ kind: "demo", id: item.slug });

      const prefixed = resolveLessonPageId(`demo-${item.slug}`);
      expect(prefixed).toEqual({ kind: "demo", id: item.slug });

      const hrefEn = buildDemoLessonHref(item.slug, "en");
      expect(hrefEn).toBe(`/lesson/${item.slug}?lang=en`);
      expect(hrefEn).not.toContain("undefined");
      expect(hrefEn).not.toContain("null");

      const hrefBn = buildDemoLessonHref(item.slug, "bn");
      expect(hrefBn).toBe(`/lesson/${item.slug}?lang=bn`);
    }
  });

  it("resolves mode slugs, prefixed mode slugs, and legacy demo aliases", () => {
    for (const mode of ["topic_explainer", "socratic_helper", "exam_prep"] as const) {
      expect(resolveLessonPageId(mode)).toEqual({ kind: "sample", id: mode, mode });
      expect(resolveLessonPageId(`demo-${mode}`)).toEqual({ kind: "sample", id: mode, mode });
    }
    const expectedAliases: Record<string, string> = {
      fractions: "fractions-adding",
      linear_eq: "algebra-balance",
      sky_scatter: "science-why-sky-blue",
      right_triangle: "geometry-triangle-area",
    };
    for (const sample of SAMPLE_LESSONS) {
      const res = resolveLessonPageId(sample.id);
      const canonical = expectedAliases[sample.id];
      if (canonical) {
        expect(res).toEqual({ kind: "demo", id: canonical });
      } else {
        expect(res).toEqual({ kind: "sample", id: sample.id, mode: sample.mode });
      }
    }
  });

  it("resolves valid UUIDs and rejects undefined/null/invalid slugs", () => {
    const uuid = "123e4567-e89b-12d3-a456-426614174000";
    expect(resolveLessonPageId(uuid)).toEqual({ kind: "uuid", id: uuid });
    expect(resolveLessonPageId("undefined")).toBeNull();
    expect(resolveLessonPageId("null")).toBeNull();
    expect(resolveLessonPageId("")).toBeNull();
    expect(resolveLessonPageId("   ")).toBeNull();
    expect(resolveLessonPageId("does-not-exist")).toBeNull();
  });
});
