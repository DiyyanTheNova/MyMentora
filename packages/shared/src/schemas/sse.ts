// ---- Path: /packages/shared/src/schemas/sse.ts ----
import { z } from "zod";
import { LIMITS } from "../constants";
import { ErrorCodeSchema, QaAnswerMetaSchema, ToolNameSchema } from "./api";
import { LanguageSchema, ModeSchema, UuidSchema, safeText } from "./common";
import { SlideHeaderSchema, StepSchema } from "./lesson-protocol";

export const LessonPhaseSchema = z.enum(["ingest", "ocr", "embed", "plan", "steps"]);

const Idx = (max: number) => z.number().int().min(0).max(max);

export const SseEventSchema = z.discriminatedUnion("event", [
  z.object({
    event: z.literal("lesson.status"),
    data: z.object({ phase: LessonPhaseSchema, progress: z.number().min(0).max(1), message_key: z.string().max(64) }),
  }),
  z.object({
    event: z.literal("lesson.meta"),
    data: z.object({
      lesson_id: UuidSchema,
      title: safeText(120),
      mode: ModeSchema,
      language: LanguageSchema,
      fixture: z.boolean().default(false),
    }),
  }),
  z.object({
    event: z.literal("slide"),
    data: z.object({ slide_index: Idx(LIMITS.MAX_SLIDES - 1), slide: SlideHeaderSchema }),
  }),
  z.object({
    event: z.literal("step"),
    data: z.object({
      slide_index: Idx(LIMITS.MAX_SLIDES - 1),
      step_index: Idx(LIMITS.MAX_STEPS_PER_SLIDE - 1),
      step: StepSchema,
    }),
  }),
  z.object({
    event: z.literal("lesson.done"),
    data: z.object({ slide_count: z.number().int().min(1), step_count: z.number().int().min(1) }),
  }),

  // Q&A stream (POST /v1/qa)
  z.object({ event: z.literal("qa.accepted"), data: z.object({ request_id: UuidSchema, used_vision: z.boolean() }) }),
  z.object({
    event: z.literal("qa.step"),
    data: z.object({ request_id: UuidSchema, n: Idx(LIMITS.QA_MAX_STEPS - 1), step: StepSchema }),
  }),
  z.object({ event: z.literal("qa.done"), data: z.object({ request_id: UuidSchema, meta: QaAnswerMetaSchema }) }),

  z.object({
    event: z.literal("tool_activity"),
    data: z.object({ tool: ToolNameSchema, label: safeText(120) }),
  }),
  z.object({
    event: z.literal("error"),
    data: z.object({ code: ErrorCodeSchema, message_key: z.string().max(64), retryable: z.boolean() }),
  }),
  z.object({ event: z.literal("ping"), data: z.object({}) }),
]);
export type SseEvent = z.infer<typeof SseEventSchema>;
