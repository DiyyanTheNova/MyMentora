// ---- Path: /packages/shared/test/demos.test.ts ----
import { describe, expect, it } from "vitest";
import {
  ALL_DEMO_ENTRIES,
  DEMO_CATALOG,
  DEMO_LESSONS,
  DEMO_SLUG_VALUES,
  PublicLessonProtocolSchema,
  resolveDemoSlug,
  resolveSampleMode,
} from "../src/index";

describe("15 interactive demo lessons", () => {
  it("contains exactly 15 unique slugs with 3 sections each", () => {
    expect(DEMO_SLUG_VALUES).toHaveLength(15);
    expect(DEMO_CATALOG).toHaveLength(15);
    expect(ALL_DEMO_ENTRIES).toHaveLength(15);

    const unique = new Set(DEMO_CATALOG.map((c) => c.slug));
    expect(unique.size).toBe(15);

    for (const entry of ALL_DEMO_ENTRIES) {
      expect(entry.protocol.slides).toHaveLength(3);
      expect(entry.meta.thumbnailPath).toMatch(/^\/demos\/[a-z0-9-]+\.svg$/);
      expect(resolveDemoSlug(entry.meta.slug)).toBe(entry.meta.slug);
      expect(resolveSampleMode(entry.meta.slug)).toBe(entry.meta.mode);
    }
  });

  it("validates every demo fixture strictly against PublicLessonProtocolSchema", () => {
    for (const slug of DEMO_SLUG_VALUES) {
      const entry = DEMO_LESSONS[slug];
      const parsed = PublicLessonProtocolSchema.safeParse(entry.protocol);
      expect(parsed.success, parsed.success ? "" : `${slug}: ${JSON.stringify(parsed.error.issues)}`).toBe(true);
    }
  });

  it("includes the Bangla Pythagoras lesson with Bangla narration and language='bn'", () => {
    const bn = DEMO_LESSONS["bn-pythagoras-theorem"];
    expect(bn.meta.language).toBe("bn");
    expect(bn.protocol.language).toBe("bn");
    expect(bn.protocol.slides[0]?.steps[0]?.speech_text).toMatch(/[\u0980-\u09FF]/);
  });
});
