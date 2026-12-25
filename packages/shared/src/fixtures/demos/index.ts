// ---- Path: /packages/shared/src/fixtures/demos/index.ts ----
import { z } from "zod";
import { MATH_DEMOS } from "./math";
import { MORE_DEMOS } from "./more";
import { PHYSICS_DEMOS } from "./physics";
import { SCIENCE_DEMOS } from "./science";
import {
  DEMO_SLUG_VALUES,
  type DemoCatalogItem,
  type DemoCategory,
  type DemoLessonEntry,
  type DemoSlug,
} from "./types";

export { DEMO_SLUG_VALUES, type DemoCatalogItem, type DemoCategory, type DemoLessonEntry, type DemoSlug };

export const DemoSlugSchema = z.enum(DEMO_SLUG_VALUES);

export const ALL_DEMO_ENTRIES: readonly DemoLessonEntry[] = [
  ...MATH_DEMOS,
  ...PHYSICS_DEMOS,
  ...SCIENCE_DEMOS,
  ...MORE_DEMOS,
];

export const DEMO_CATALOG: readonly DemoCatalogItem[] = ALL_DEMO_ENTRIES.map((d) => d.meta);

export const DEMO_LESSONS: Record<DemoSlug, DemoLessonEntry> = Object.fromEntries(
  ALL_DEMO_ENTRIES.map((entry) => [entry.meta.slug, entry]),
) as Record<DemoSlug, DemoLessonEntry>;

export function resolveDemoSlug(id: string): DemoSlug | null {
  return DemoSlugSchema.safeParse(id).success ? (id as DemoSlug) : null;
}

export function getDemoLesson(slug: DemoSlug): DemoLessonEntry {
  return DEMO_LESSONS[slug];
}
