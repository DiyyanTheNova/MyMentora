// ---- Path: apps/web/src/lib/routes/lesson-route.ts ----
import {
  ModeSchema,
  resolveDemoSlug,
  resolveSampleMode,
  UuidSchema,
  type DemoSlug,
  type Mode,
} from "@tutor/shared";

export type ResolvedLessonRoute =
  | { kind: "uuid"; id: string }
  | { kind: "demo"; id: DemoSlug }
  | { kind: "sample"; id: string; mode: Mode };

/** Legacy/short slug aliases mapped directly to the 15 canonical demo slugs. */
export const DEMO_SLUG_ALIASES: Readonly<Record<string, DemoSlug>> = {
  fractions: "fractions-adding",
  equations: "algebra-balance",
  linear_eq: "algebra-balance",
  sky: "science-why-sky-blue",
  sky_scatter: "science-why-sky-blue",
  triangle: "geometry-triangle-area",
  right_triangle: "geometry-triangle-area",
};

/** Resolves any canonical demo slug, `demo-<slug>`, or legacy alias to a `DemoSlug` (or null). */
export function resolveDemoRouteSlug(rawSlug: string): DemoSlug | null {
  const slug = rawSlug.trim();
  if (!slug || slug === "undefined" || slug === "null") return null;

  const direct = resolveDemoSlug(slug);
  if (direct) return direct;

  const alias = DEMO_SLUG_ALIASES[slug];
  if (alias) return alias;

  if (slug.startsWith("demo-")) {
    const stripped = slug.slice("demo-".length);
    return resolveDemoSlug(stripped) ?? DEMO_SLUG_ALIASES[stripped] ?? null;
  }

  return null;
}

/**
 * Resolves a `/lesson/[lessonId]` route param safely.
 * Accepts:
 * - Postgres UUIDs
 * - Any of the 15 canonical demo slugs (`fractions-adding`, ...), `demo-<slug>`, or legacy aliases
 * - Mode slugs (`topic_explainer`, `socratic_helper`, `exam_prep`) and sample slugs
 */
export function resolveLessonPageId(rawId: string): ResolvedLessonRoute | null {
  const id = rawId.trim();
  if (!id || id === "undefined" || id === "null") return null;

  if (UuidSchema.safeParse(id).success) {
    return { kind: "uuid", id };
  }

  const demoSlug = resolveDemoRouteSlug(id);
  if (demoSlug) {
    return { kind: "demo", id: demoSlug };
  }

  if (id.startsWith("demo-")) {
    const stripped = id.slice("demo-".length);
    const prefixedMode = ModeSchema.safeParse(stripped);
    if (prefixedMode.success) {
      return { kind: "sample", id: prefixedMode.data, mode: prefixedMode.data };
    }
  }

  const sampleMode = resolveSampleMode(id);
  if (sampleMode) {
    return { kind: "sample", id, mode: sampleMode };
  }

  return null;
}

/** Builds a guaranteed-valid instant demo URL (`/demo/<slug>`). */
export function buildDemoHref(slug: DemoSlug): string {
  return `/demo/${slug}`;
}

/** Builds a guaranteed-valid `/lesson/[slug]?lang=<en|bn>` URL for any demo slug. */
export function buildDemoLessonHref(slug: DemoSlug, lang: "en" | "bn"): string {
  const safeLang = lang === "bn" ? "bn" : "en";
  return `/lesson/${slug}?lang=${safeLang}`;
}
