// ---- Path: /apps/api/src/services/lessons/fixture-replay.ts ----
import type { Language, Mode, PublicLessonProtocol } from "@tutor/shared";
import { getGoldenLessonBundle } from "../../fixtures";
import { computePlannerFingerprint, type LessonStore } from "./lesson-store";
import type { LessonStreamHub } from "./stream-hub";

/**
 * D20: Persists a golden lesson (public protocol in `lessons.protocol`, private notes in
 * `lesson_private`) with zero AI calls, and optionally replays it over `LessonStreamHub`.
 */
export async function replayGoldenFixture(args: {
  lessonId: string;
  ownerId: string;
  mode: Mode;
  language: Language;
  store: LessonStore;
  hub?: LessonStreamHub;
}): Promise<PublicLessonProtocol> {
  const { protocol, notes } = getGoldenLessonBundle({
    lessonId: args.lessonId,
    mode: args.mode,
    language: args.language,
  });

  await args.store.saveTeacherNotes({
    lessonId: args.lessonId,
    ownerId: args.ownerId,
    notes,
    fingerprint: computePlannerFingerprint({
      sourceKind: "prompt",
      mode: args.mode,
      language: args.language,
      pdfSha256: null,
      userPrompt: protocol.title,
    }),
  });

  await args.store.markLessonReady(args.lessonId, protocol, {
    fixture: true,
    mode: args.mode,
  });

  if (args.hub) {
    args.hub.publish(args.lessonId, {
      event: "lesson.meta",
      data: {
        lesson_id: args.lessonId,
        title: protocol.title,
        mode: protocol.mode,
        language: protocol.language,
        fixture: true,
      },
    });

    let stepCount = 0;
    protocol.slides.forEach((slide, slideIndex) => {
      args.hub?.publish(args.lessonId, {
        event: "slide",
        data: {
          slide_index: slideIndex,
          slide: {
            id: slide.id,
            title: slide.title,
            source_pages: slide.source_pages,
            ...(slide.illustration ? { illustration: slide.illustration } : {}),
          },
        },
      });

      slide.steps.forEach((step, stepIndex) => {
        stepCount += 1;
        args.hub?.publish(args.lessonId, {
          event: "step",
          data: {
            slide_index: slideIndex,
            step_index: stepIndex,
            step,
          },
        });
      });
    });

    args.hub.publish(args.lessonId, {
      event: "lesson.done",
      data: {
        slide_count: protocol.slides.length,
        step_count: stepCount,
      },
    });
  }

  return protocol;
}
