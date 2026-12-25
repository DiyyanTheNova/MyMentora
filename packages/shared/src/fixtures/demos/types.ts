// ---- Path: /packages/shared/src/fixtures/demos/types.ts ----
import type { Language, Mode } from "../../schemas/common";
import type { PublicLessonProtocol } from "../../schemas/lesson-protocol";

export type DemoCategory = "math" | "physics" | "bio_chem" | "cse" | "history" | "bn";

export interface DemoCatalogItem {
  slug: DemoSlug;
  title: string;
  titleBn: string;
  subject: string;
  subjectBn: string;
  category: DemoCategory;
  mode: Mode;
  language: Language;
  thumbnailPath: string;
  estimatedMinutes: number;
  highlightTag: string;
  highlightTagBn: string;
}

export const DEMO_SLUG_VALUES = [
  "fractions-adding",
  "algebra-balance",
  "geometry-triangle-area",
  "calculus-sin-derivative",
  "calculus-quadratic-parabola",
  "physics-newtons-second-law",
  "physics-projectile-motion",
  "physics-ohms-law",
  "science-why-sky-blue",
  "biology-photosynthesis",
  "biology-dna-helix",
  "chemistry-balancing-water",
  "cse-binary-search",
  "history-space-race",
  "bn-pythagoras-theorem",
] as const;

export type DemoSlug = (typeof DEMO_SLUG_VALUES)[number];

export interface DemoLessonEntry {
  meta: DemoCatalogItem;
  protocol: PublicLessonProtocol;
  summary: string;
  finalAnswer: string;
}
