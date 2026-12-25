// ---- Path: /packages/shared/src/schemas/api.ts ----
import { z } from "zod";
import { LIMITS } from "../constants";
import { DEMO_LESSONS, DEMO_SLUG_VALUES, resolveDemoSlug } from "../fixtures/demos/index";
import { BridgeKeySchema, LanguageSchema, ModeSchema, PdfPageSchema, PlaybackPointerSchema, UuidSchema } from "./common";
import { PublicLessonProtocolSchema, SlideSchema, StepSchema } from "./lesson-protocol";
import { GeminiVoicePresetSchema } from "./voice";

/* ───────────── Errors ───────────── */

export const ErrorCodeSchema = z.enum([
  "validation_failed", "unauthorized", "forbidden", "not_found", "conflict",
  "pdf_invalid", "pdf_too_large", "pdf_too_many_pages", "pdf_encrypted", "pdf_unsafe",
  "image_invalid", "audio_invalid",
  "file_unsupported", "file_invalid", "file_too_large",
  "rate_limited", "quota_exceeded", "capacity",
  "ai_unavailable", "ai_invalid_output", "generation_failed",
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ApiErrorSchema = z.object({
  error: z.object({
    code: ErrorCodeSchema,
    message: z.string().max(300),
    message_key: z.string().max(64), // i18n key resolved on the client
    request_id: z.string().max(64),
    retryable: z.boolean(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export const HealthResponseSchema = z.object({ ok: z.literal(true) });

/* ───────────── Lessons ───────────── */

export const LessonStatusSchema = z.enum(["queued", "ingesting", "planning", "streaming", "ready", "failed"]);
export type LessonStatus = z.infer<typeof LessonStatusSchema>;

/** multipart booleans arrive as "true"/"false" strings. */
const BoolField = z.union([z.boolean(), z.enum(["true", "false"]).transform((v) => v === "true")]);

/**
 * POST /v1/lessons — multipart/form-data (field `pdf` optional file + these fields) or application/json.
 * Exactly ONE source rule (enforced by validateCreateLessonSource):
 *   - pdf file present (prompt optional, used as the student's focus question), OR
 *   - prompt only, OR
 *   - source_lesson_id only (mode switch: reuses PDF, chunks and teacher notes; reruns Pass 2 only).
 */
export const ExtractedDocumentChunkSchema = z.object({
  index: z.number().int().min(0).max(200),
  page: z.number().int().min(1).max(500),
  text: z.string().trim().min(1).max(4000),
});
export type ExtractedDocumentChunk = z.infer<typeof ExtractedDocumentChunkSchema>;

export const ExtractedDocumentSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  pageCount: z.number().int().min(1).max(500),
  text: z.string().max(50_000),
  chunks: z.array(ExtractedDocumentChunkSchema).min(1).max(60),
});
export type ExtractedDocument = z.infer<typeof ExtractedDocumentSchema>;

export const CreateLessonFieldsSchema = z.object({
  mode: ModeSchema,
  language: LanguageSchema,
  prompt: z.string().trim().min(1).max(LIMITS.PROMPT_MAX).optional(),
  source_lesson_id: UuidSchema.optional(),
  illustrations: BoolField.default(false),
  target_slides: z.coerce.number().int().min(3).max(12).optional(),
  extracted_document: ExtractedDocumentSchema.optional(),
});
export type CreateLessonFields = z.infer<typeof CreateLessonFieldsSchema>;

export function validateCreateLessonSource(f: CreateLessonFields, hasPdf: boolean): string | null {
  if (f.source_lesson_id) {
    return hasPdf || f.prompt || f.extracted_document
      ? "source_lesson_id cannot be combined with pdf, prompt, or extracted_document"
      : null;
  }
  if (!hasPdf && !f.prompt && !f.extracted_document) return "provide a pdf, extracted_document, or a prompt";
  return null;
}

export const StudyFileKindSchema = z.enum(["pdf", "image", "txt", "docx", "pptx"]);
export type StudyFileKind = z.infer<typeof StudyFileKindSchema>;

export const CreateLessonResponseSchema = z.object({
  lesson_id: UuidSchema,
  status: LessonStatusSchema,
  stream_path: z.string().startsWith("/v1/lessons/"),
  source: z.object({
    kind: z.enum(["pdf", "prompt"]),
    file_kind: StudyFileKindSchema.optional(),
    page_count: z.number().int().optional(),
    scanned_pages_estimate: z.number().int().optional(),
    bytes: z.number().int().optional(),
  }),
});
export type CreateLessonResponse = z.infer<typeof CreateLessonResponseSchema>;

export const DemoLessonResponseSchema = z.object({
  lesson_id: z.string().min(1),
  status: LessonStatusSchema,
  stream_path: z.string().startsWith("/v1/lessons/"),
  source: z.object({
    kind: z.enum(["pdf", "prompt"]),
    file_kind: StudyFileKindSchema.optional(),
    page_count: z.number().int().optional(),
    scanned_pages_estimate: z.number().int().optional(),
    bytes: z.number().int().optional(),
  }),
});
export type DemoLessonResponse = z.infer<typeof DemoLessonResponseSchema>;

export const QaHistoryItemSchema = z.object({
  id: UuidSchema,
  request_id: UuidSchema,
  question: z.string().nullable(),
  answer_steps: z.array(StepSchema).default([]),
  cited_pages: z.array(PdfPageSchema).default([]),
  created_at: z.string(),
});
export type QaHistoryItem = z.infer<typeof QaHistoryItemSchema>;

export const LessonDetailResponseSchema = z.object({
  id: UuidSchema,
  status: LessonStatusSchema,
  mode: ModeSchema,
  language: LanguageSchema,
  title: z.string().max(120),
  illustrations: z.boolean().default(false),
  fixture: z.boolean().default(false),
  source_lesson_id: UuidSchema.nullable(),
  notebook_id: UuidSchema.nullable(),
  kept_at: z.string().datetime({ offset: true }).nullable(),
  created_at: z.string().datetime({ offset: true }),
  progress: PlaybackPointerSchema,
  protocol: PublicLessonProtocolSchema.nullable(), // null until ready; partial lessons replay via /stream
  qa_history: z.array(QaHistoryItemSchema).optional(),
});
export type LessonDetailResponse = z.infer<typeof LessonDetailResponseSchema>;

export const DeleteLessonResponseSchema = z.object({ deleted: z.literal(true) });
export type DeleteLessonResponse = z.infer<typeof DeleteLessonResponseSchema>;

export const ExtendLessonRequestSchema = z.object({
  count: z.coerce.number().int().min(1).max(3).default(2),
  focus: z.string().trim().min(1).max(400).optional(),
});
export type ExtendLessonRequest = z.infer<typeof ExtendLessonRequestSchema>;

export const ExtendLessonResponseSchema = z.object({
  slides: z.array(SlideSchema),
  total_slides: z.number().int().min(1),
});
export type ExtendLessonResponse = z.infer<typeof ExtendLessonResponseSchema>;

/* ───────────── Circle-and-Ask / Q&A ───────────── */

export const QaInputKindSchema = z.enum(["text", "voice", "circle"]);
export const QaContextSchema = z.enum(["raise_hand", "socratic_reply"]);

export const SnapshotMetaSchema = z.object({
  width: z.number().int().min(LIMITS.QA_PNG_MIN_DIM).max(LIMITS.QA_PNG_MAX_DIM),
  height: z.number().int().min(LIMITS.QA_PNG_MIN_DIM).max(LIMITS.QA_PNG_MAX_DIM),
  device_pixel_ratio: z.number().min(1).max(3),
  stroke_count: z.number().int().min(1).max(500),
});

/**
 * POST /v1/qa
 *  - kind "text" | "voice": application/json body = this schema.
 *  - kind "circle": multipart/form-data -> field `meta` (JSON string of this schema) + file `snapshot` (image/png).
 * The server loads slide data itself from `pointer` (D12) — the client never sends slide JSON.
 */
export const SAMPLE_SLUG_VALUES = [
  "fractions",
  "linear_eq",
  "equations",
  "sky_scatter",
  "sky",
  "right_triangle",
  "triangle",
  ...DEMO_SLUG_VALUES,
] as const;

export const SampleSlugSchema = z.enum(SAMPLE_SLUG_VALUES);
export const LessonRefIdSchema = z.union([UuidSchema, ModeSchema, SampleSlugSchema]);

const SAMPLE_MODE_MAP: Record<string, z.infer<typeof ModeSchema>> = {
  topic_explainer: "topic_explainer",
  socratic_helper: "socratic_helper",
  exam_prep: "exam_prep",
  fractions: "topic_explainer",
  linear_eq: "socratic_helper",
  equations: "socratic_helper",
  sky_scatter: "topic_explainer",
  sky: "topic_explainer",
  right_triangle: "exam_prep",
  triangle: "exam_prep",
  "00000000-0000-4000-8000-000000000001": "topic_explainer",
  "00000000-0000-4000-8000-000000000002": "socratic_helper",
  "00000000-0000-4000-8000-000000000003": "exam_prep",
};

/** Maps built-in Sample Lesson slugs, 15 demo slugs, mode slugs, or fixture UUIDs to their canonical Mode (null for user UUIDs). */
export function resolveSampleMode(lessonId: string): z.infer<typeof ModeSchema> | null {
  const demo = resolveDemoSlug(lessonId);
  if (demo) return DEMO_LESSONS[demo].meta.mode;
  return SAMPLE_MODE_MAP[lessonId] ?? null;
}

export const QaRequestMetaSchema = z
  .object({
    request_id: UuidSchema, // idempotency key; (owner_id, request_id) unique
    lesson_id: LessonRefIdSchema,
    pointer: PlaybackPointerSchema, // where the hand was raised (the step that just finished)
    language: LanguageSchema, // answer language
    context: QaContextSchema,
    kind: QaInputKindSchema,
    question_text: z.string().trim().min(1).max(LIMITS.QA_TEXT_MAX).optional(),
    transcript_confidence: z.number().min(0).max(1).optional(),
    snapshot: SnapshotMetaSchema.optional(),
    reveal_solution: z.boolean().default(false), // explicit, confirmed student action; socratic_reply only
    local_context_chunks: z.array(z.object({ page: z.number().int().min(1).max(500), text: z.string().trim().min(1).max(1500) })).max(6).optional(),
  })
  .superRefine((v, ctx) => {
    const add = (message: string, path: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message, path: [path] });
    if (v.kind === "circle" && !v.snapshot) add("circle requires snapshot metadata", "snapshot");
    if (v.kind !== "circle" && v.snapshot) add("snapshot only allowed for circle", "snapshot");
    if (v.kind !== "circle" && !v.question_text) add("question_text required for text/voice", "question_text");
    if (v.reveal_solution && v.context !== "socratic_reply") add("reveal_solution only valid for socratic_reply", "reveal_solution");
  });
export type QaRequestMeta = z.infer<typeof QaRequestMetaSchema>;

export const RetrievalModeSchema = z.enum(["vector", "keyword", "page_order", "none"]);
export type RetrievalMode = z.infer<typeof RetrievalModeSchema>;

export const ToolNameSchema = z.enum([
  "google_search",
  "verify_math",
  "request_illustration",
  "search_lesson_pdf",
]);
export type ToolName = z.infer<typeof ToolNameSchema>;

export const GroundingLinkSchema = z.object({
  title: z.string().max(160),
  url: z.string().url().max(500),
});
export type GroundingLink = z.infer<typeof GroundingLinkSchema>;

export const CapabilitiesResponseSchema = z.object({
  liveVoiceEnabled: z.boolean(),
  illustrationsEnabled: z.boolean(),
  ttsEnabled: z.boolean().default(false),
  studioAvailable: z.boolean().optional(),
  liveModel: z.string().nullable(),
});
export type CapabilitiesResponse = z.infer<typeof CapabilitiesResponseSchema>;

export const QaAnswerMetaSchema = z.object({
  expects_reply: z.boolean(), // true -> client enters WAITING_SOCRATIC_INPUT
  resolved: z.boolean(), // socratic: student reached the answer
  hint_level: z.number().int().min(0).max(LIMITS.MAX_HINT_LEVEL),
  cited_pages: z.array(PdfPageSchema).max(6),
  used_vision: z.boolean(),
  grounded_in_source: z.boolean(), // false -> answer not found in the PDF (UI shows "not in your PDF" badge)
  retrieval: RetrievalModeSchema.default("none"),
  grounding_links: z.array(GroundingLinkSchema).max(5).optional(),
  illustration_url: z.string().max(500).optional(),
});
export type QaAnswerMeta = z.infer<typeof QaAnswerMetaSchema>;

/* ───────────── Speech ───────────── */

/** POST /v1/stt — multipart: field `meta` (JSON) + file `audio` (audio/webm|audio/ogg|audio/mp4|audio/wav). Audio is discarded after transcription. */
export const SttMetaSchema = z.object({
  lesson_id: LessonRefIdSchema.optional(),
  language: LanguageSchema,
  duration_ms: z.number().int().min(LIMITS.STT_AUDIO_MIN_MS).max(LIMITS.STT_AUDIO_MAX_MS),
});
export const SttResponseSchema = z.object({
  transcript: z.string().max(LIMITS.QA_TEXT_MAX),
  confidence: z.number().min(0).max(1),
  duration_ms: z.number().int(),
});

/**
 * POST /v1/tts (tier 3 only) -> audio/wav bytes. Header `X-Audio-Duration-Ms` set when known.
 * Text is resolved server-side from a reference (D19): never accepts arbitrary text.
 */
export const TtsRequestSchema = z.object({
  lesson_id: LessonRefIdSchema,
  language: LanguageSchema,
  voice_preset: GeminiVoicePresetSchema.optional(),
  ref: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("step"),
      slide_index: z.number().int().min(0).max(LIMITS.MAX_SLIDES - 1),
      step_index: z.number().int().min(0).max(LIMITS.MAX_STEPS_PER_SLIDE - 1),
    }),
    z.object({ kind: z.literal("qa"), request_id: UuidSchema, n: z.number().int().min(0).max(LIMITS.QA_MAX_STEPS - 1) }),
    z.object({ kind: z.literal("bridge"), key: BridgeKeySchema }),
  ]),
});
export type TtsRequest = z.infer<typeof TtsRequestSchema>;
