// ---- Path: apps/web/test/demo-assets.test.ts ----
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  ALL_DEMO_ENTRIES,
  DEMO_CATALOG,
  DEMO_LESSONS,
  PublicLessonProtocolSchema,
  type DemoCategory,
} from "@tutor/shared";
import { describe, expect, it } from "vitest";
import { buildDemoHref, resolveDemoRouteSlug, resolveLessonPageId } from "../src/lib/routes/lesson-route";

const PUBLIC_DIR = resolve(process.cwd(), "public");

describe("demo library fixtures, SVG assets, and legacy routes", () => {
  it("exports exactly 15 demos where every catalog slug exists in DEMO_LESSONS and passes Zod validation", () => {
    expect(DEMO_CATALOG).toHaveLength(15);
    expect(ALL_DEMO_ENTRIES).toHaveLength(15);

    for (const item of DEMO_CATALOG) {
      const entry = DEMO_LESSONS[item.slug];
      expect(entry, `missing DEMO_LESSONS entry for ${item.slug}`).toBeDefined();
      const parsed = PublicLessonProtocolSchema.safeParse(entry.protocol);
      expect(parsed.success, parsed.success ? "" : `${item.slug}: ${JSON.stringify(parsed.error.issues)}`).toBe(true);
    }
  });

  it("resolves every thumbnailPath and slide/action illustration SVG to a local file under apps/web/public/demos/", () => {
    for (const item of DEMO_CATALOG) {
      expect(item.thumbnailPath).toMatch(/^\/demos\/[a-z0-9-]+\.svg$/);
      const diskPath = resolve(PUBLIC_DIR, `.${item.thumbnailPath}`);
      expect(existsSync(diskPath), `missing thumbnail: ${item.thumbnailPath}`).toBe(true);
    }
    for (const entry of ALL_DEMO_ENTRIES) {
      for (const slide of entry.protocol.slides) {
        if (slide.illustration?.src) {
          expect(slide.illustration.src).toMatch(/^\/demos\/[a-z0-9-]+\.svg$/);
          const diskPath = resolve(PUBLIC_DIR, `.${slide.illustration.src}`);
          expect(existsSync(diskPath), `missing slide svg: ${slide.illustration.src}`).toBe(true);
        }
        for (const step of slide.steps) {
          for (const action of step.canvas_actions) {
            if ("src" in action && typeof action.src === "string" && action.src.startsWith("/demos/")) {
              expect(action.src).toMatch(/^\/demos\/[a-z0-9-]+\.svg$/);
              const diskPath = resolve(PUBLIC_DIR, `.${action.src}`);
              expect(existsSync(diskPath), `missing action svg: ${action.src}`).toBe(true);
            }
          }
        }
      }
    }
  });

  it("populates every subject filter category", () => {
    const categories: DemoCategory[] = ["math", "physics", "bio_chem", "cse", "history", "bn"];
    for (const cat of categories) {
      const matches = DEMO_CATALOG.filter((d) => d.category === cat);
      expect(matches.length, `empty category: ${cat}`).toBeGreaterThan(0);
    }
  });

  it("resolves legacy aliases and /demo/[slug] links cleanly without 404", () => {
    const aliases: Array<[string, string]> = [
      ["fractions", "fractions-adding"],
      ["equations", "algebra-balance"],
      ["sky", "science-why-sky-blue"],
      ["triangle", "geometry-triangle-area"],
      ["linear_eq", "algebra-balance"],
      ["sky_scatter", "science-why-sky-blue"],
      ["right_triangle", "geometry-triangle-area"],
    ];

    for (const [alias, canonical] of aliases) {
      expect(resolveDemoRouteSlug(alias)).toBe(canonical);
      expect(resolveLessonPageId(alias)).toEqual({ kind: "demo", id: canonical });
      expect(resolveDemoRouteSlug(`demo-${alias}`)).toBe(canonical);
    }

    for (const item of DEMO_CATALOG) {
      const href = buildDemoHref(item.slug);
      expect(href).toBe(`/demo/${item.slug}`);
      expect(resolveDemoRouteSlug(item.slug)).toBe(item.slug);
    }
  });
});
