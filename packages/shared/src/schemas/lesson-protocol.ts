// ---- Path: /packages/shared/src/schemas/lesson-protocol.ts ----
import { z } from "zod";
import { LIMITS, SCHEMA_VERSION } from "../constants";
import { CanvasActionSchema } from "./canvas-actions";
import { LanguageSchema, LocalIdSchema, ModeSchema, PdfPageSchema, UuidSchema, safeText } from "./common";
import type { Mode } from "./common";
import { checkStep } from "./validators";

/* ───────────── Step & Slide ───────────── */

export const StepBaseSchema = z.object({
  id: LocalIdSchema,
  speech_text: safeText(LIMITS.SPEECH_TEXT_MAX), // what the tutor says AND the caption; NO citation markers inside
  tts_text: safeText(LIMITS.TTS_TEXT_MAX).optional(), // optional spoken variant (math verbalised); defaults to speech_text
  canvas_actions: z.array(CanvasActionSchema).max(LIMITS.MAX_ACTIONS_PER_STEP).default([]),
  wait_for_student: z.boolean().default(false),
});
export const StepSchema = StepBaseSchema.superRefine(checkStep);
export type Step = z.infer<typeof StepSchema>;

export const SlideHeaderSchema = z.object({
  id: LocalIdSchema,
  title: safeText(80),
  source_pages: z.array(PdfPageSchema).max(LIMITS.MAX_SLIDE_PAGES).default([]),
  illustration: z
    .object({
      subject: safeText(LIMITS.ILLUSTRATION_SUBJECT_MAX),
      src: z
        .string()
        .regex(/^\/demos\/[a-z0-9-]+\.svg$/, "illustration src must be a local /demos/*.svg path")
        .optional(),
      caption: safeText(120).optional(),
    })
    .optional(),
});
export type SlideHeader = z.infer<typeof SlideHeaderSchema>;

export const SlideSchema = SlideHeaderSchema.extend({
  steps: z.array(StepSchema).min(1).max(LIMITS.MAX_STEPS_PER_SLIDE),
});
export type Slide = z.infer<typeof SlideSchema>;

/* ───────────── Hidden Teacher's Notes (Pass 1) — SERVER ONLY ───────────── */

const note = (max: number) => z.string().trim().min(1).max(max);

export const TeacherNotesSchema = z.object({
  core_objective: note(300),
  /**
   * Compact (<= ~300 tokens) summary of what is currently on the board, injected into Q&A prompts
   * instead of the full slide JSON. Lives ONLY in server-side lesson_private (D7).
   */
  board_summary: note(LIMITS.BOARD_SUMMARY_MAX_CHARS),
  worked_solution: z.object({
    steps: z
      .array(z.object({ n: z.number().int().min(1).max(12), explanation: note(400), result: note(120).optional() }))
      .min(1)
      .max(12),
    final_answer: note(300), // for non-computational topics: the key takeaway
    verification: z.object({
      method: z.enum(["independent_resolve", "back_substitution", "dimensional_check", "source_cited"]),
      passed: z.boolean(),
      notes: note(300),
    }),
  }),
  likely_misconceptions: z
    .array(z.object({ misconception: note(200), why_it_happens: note(200), correction: note(240) }))
    .max(6),
  exam_traps: z.array(z.object({ trap: note(200), how_to_avoid: note(240), source_page: PdfPageSchema.optional() })).max(6),
  source_pages_used: z.array(PdfPageSchema).max(LIMITS.PDF_MAX_PAGES_USER),
});
export type TeacherNotes = z.infer<typeof TeacherNotesSchema>;

/* ───────────── Lesson Protocol ───────────── */

const LessonSourceSchema = z.object({
  kind: z.enum(["pdf", "prompt"]),
  page_count: z.number().int().min(1).max(LIMITS.PDF_MAX_PAGES_USER).optional(),
});

export const LessonProtocolBaseSchema = z.object({
  schema_version: z.literal(SCHEMA_VERSION),
  lesson_id: UuidSchema,
  mode: ModeSchema,
  language: LanguageSchema,
  title: safeText(120),
  source: LessonSourceSchema,
  teacher_notes: TeacherNotesSchema,
  slides: z.array(SlideSchema).min(1).max(LIMITS.MAX_SLIDES),
});

type ProtocolLike = {
  mode: Mode;
  source: z.infer<typeof LessonSourceSchema>;
  slides: Slide[];
  teacher_notes?: TeacherNotes;
};

function checkProtocol(p: ProtocolLike, ctx: z.RefinementCtx): void {
  const fail = (message: string, path: (string | number)[]) =>
    ctx.addIssue({ code: z.ZodIssueCode.custom, message, path });

  const slideIds = new Set<string>();
  const stepIds = new Set<string>();
  const actionIds = new Set<string>();
  let checks = 0;
  let quizzes = 0;

  p.slides.forEach((slide, si) => {
    if (slideIds.has(slide.id)) fail("duplicate slide id", ["slides", si, "id"]);
    slideIds.add(slide.id);

    slide.steps.forEach((step, ti) => {
      if (stepIds.has(step.id)) fail("duplicate step id", ["slides", si, "steps", ti, "id"]);
      stepIds.add(step.id);

      step.canvas_actions.forEach((a, ai) => {
        const path = ["slides", si, "steps", ti, "canvas_actions", ai];
        if (actionIds.has(a.id)) fail("duplicate action id across lesson", [...path, "id"]);

        if (a.type === "annotate_target" && !actionIds.has(a.target_id))
          fail("annotate_target must reference an earlier action", [...path, "target_id"]);

        if (a.type === "source_citation") {
          if (p.source.kind !== "pdf") fail("citations require a pdf source", path);
          else if (p.source.page_count && a.page > p.source.page_count)
            fail("citation page exceeds document length", [...path, "page"]);
          else if (p.teacher_notes && !p.teacher_notes.source_pages_used.includes(a.page))
            fail("citation page not in teacher_notes.source_pages_used", [...path, "page"]);
        }
        if (a.type === "check_for_understanding") checks += 1;
        if (a.type === "diagnostic_quiz") quizzes += 1;
        actionIds.add(a.id);
      });
    });
  });

  const lastSlide = p.slides[p.slides.length - 1];
  const lastStep = lastSlide ? lastSlide.steps[lastSlide.steps.length - 1] : undefined;
  const lastAction = lastStep ? lastStep.canvas_actions[lastStep.canvas_actions.length - 1] : undefined;

  if (p.mode === "exam_prep") {
    if (quizzes !== 1 || lastAction?.type !== "diagnostic_quiz")
      fail("exam_prep must end with exactly one diagnostic_quiz as the final action", ["slides"]);
  } else if (quizzes > 0) {
    fail("diagnostic_quiz is only allowed in exam_prep", ["slides"]);
  }
  if (p.mode === "socratic_helper" && checks < 1) fail("socratic_helper requires at least one check_for_understanding", ["slides"]);
  if (p.mode !== "socratic_helper" && checks > 2) fail("at most 2 check_for_understanding outside socratic_helper", ["slides"]);
}

/** Server-internal (includes hidden notes). Persist notes ONLY in lesson_private. */
export const LessonProtocolSchema = LessonProtocolBaseSchema.superRefine(checkProtocol);
export type LessonProtocol = z.infer<typeof LessonProtocolSchema>;

/** Client-facing. Stored in lessons.protocol. `teacher_notes` is removed by construction (D7). */
export const PublicLessonProtocolSchema = LessonProtocolBaseSchema.omit({ teacher_notes: true }).superRefine(checkProtocol);
export type PublicLessonProtocol = z.infer<typeof PublicLessonProtocolSchema>;

/* ───────────── Pass 2 wire format: JSON Lines from the fast model ───────────── */

export const Pass2SlideLineSchema = SlideHeaderSchema.extend({ t: z.literal("slide") });
export const Pass2StepLineSchema = StepBaseSchema.extend({ t: z.literal("step"), slide_id: LocalIdSchema }).superRefine(checkStep);
export const Pass2LineSchema = z.union([Pass2SlideLineSchema, Pass2StepLineSchema]);
export type Pass2Line = z.infer<typeof Pass2LineSchema>;

/* ───────────── Q&A wire format (R5/R6): <= 5 step lines + one meta line ───────────── */

/** Q&A steps never block and never annotate main-board actions (the sub-view is a separate layer — I-4). */
export const QaStepLineSchema = StepBaseSchema.extend({ t: z.literal("step") })
  .superRefine(checkStep)
  .refine(
    (s) =>
      s.canvas_actions.every(
        (a) => a.type !== "check_for_understanding" && a.type !== "diagnostic_quiz" && a.type !== "annotate_target",
      ),
    { message: "qa steps may not contain blocking or annotate actions" },
  );

/** Model reports intent only; hint_level, cited_pages, used_vision, grounded_in_source, retrieval are server-computed. */
export const QaModelMetaLineSchema = z.object({
  t: z.literal("meta"),
  expects_reply: z.boolean(),
  resolved: z.boolean().default(false),
});
export const QaLineSchema = z.union([QaStepLineSchema, QaModelMetaLineSchema]);
export type QaLine = z.infer<typeof QaLineSchema>;
