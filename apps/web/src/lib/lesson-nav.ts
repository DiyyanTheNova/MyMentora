// ---- Path: apps/web/src/lib/lesson-nav.ts ----
import type { PlaybackPointer } from "@tutor/shared";

type SlidesLike = { slides: ReadonlyArray<{ steps: readonly unknown[] }> };

export function nextPointer(p: SlidesLike, at: PlaybackPointer): PlaybackPointer | null {
  const slide = p.slides[at.slide_index];
  if (!slide) return null;
  if (at.step_index + 1 < slide.steps.length) return { slide_index: at.slide_index, step_index: at.step_index + 1 };
  if (at.slide_index + 1 < p.slides.length) return { slide_index: at.slide_index + 1, step_index: 0 };
  return null;
}

export function prevPointer(p: SlidesLike, at: PlaybackPointer): PlaybackPointer | null {
  if (at.step_index > 0) return { slide_index: at.slide_index, step_index: at.step_index - 1 };
  const prev = p.slides[at.slide_index - 1];
  if (!prev) return null;
  return { slide_index: at.slide_index - 1, step_index: Math.max(0, prev.steps.length - 1) };
}
