// ---- Path: apps/web/test/demo-assets.test.ts ----
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { ALL_DEMO_ENTRIES, DEMO_CATALOG, type DemoCategory } from "@tutor/shared";
import { describe, expect, it } from "vitest";

const PUBLIC_DIR = resolve(process.cwd(), "public");

describe("demo library SVG assets and filters", () => {
  it("resolves every thumbnailPath and slide illustration src to a local SVG file", () => {
    expect(DEMO_CATALOG).toHaveLength(15);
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
});
