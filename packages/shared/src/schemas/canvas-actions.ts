// ---- Path: /packages/shared/src/schemas/canvas-actions.ts ----
import { z } from "zod";
import { LIMITS } from "../constants";
import { LocalIdSchema, PdfPageSchema, safeText } from "./common";

const Point = z.object({
  x: z.number().min(-1000).max(1000),
  y: z.number().min(-1000).max(1000),
});
const Range = z.object({
  min: z.number().min(-10000).max(10000),
  max: z.number().min(-10000).max(10000),
});

/**
 * `at` = fraction (0..0.9) of the step's speech duration at which the action is revealed.
 * Omitted -> server `step-guard` assigns evenly spaced values. Remaining actions are always
 * flushed when the step's audio ends (see ARCHITECTURE §5 rule R-04).
 */
const ActionBase = z.object({
  id: LocalIdSchema,
  at: z.number().min(0).max(0.9).default(0),
});

/* 1 */
export const WriteTextActionSchema = ActionBase.extend({
  type: z.literal("write_text"),
  text: safeText(240),
  style: z.enum(["heading", "body", "handwritten_note", "problem_setup", "exam_trap", "final_answer"]),
  highlight: z.boolean().default(false), // Marker Yellow swipe behind text
});

/* 2 */
export const RenderLatexActionSchema = ActionBase.extend({
  type: z.literal("render_latex"),
  latex: z.string().trim().min(1).max(300), // semantic safety in validators.ts
  display: z.boolean().default(true),
  style: z.enum(["plain", "problem_setup", "final_answer"]).default("plain"),
  highlight: z.boolean().default(false),
  caption: safeText(120).optional(),
});

/* 3 */
export const PlotFunctionActionSchema = ActionBase.extend({
  type: z.literal("plot_function"),
  title: safeText(60).optional(),
  functions: z
    .array(
      z.object({
        expr: z.string().trim().min(1).max(120), // allow-listed in validators.ts; variable is `x`
        label: safeText(32).optional(),
        ink: z.enum(["charcoal", "coral", "emerald"]).default("coral"),
      }),
    )
    .min(1)
    .max(3),
  x_domain: Range,
  y_domain: Range.optional(),
  points: z
    .array(
      z.object({
        x: z.number().min(-10000).max(10000),
        y: z.number().min(-10000).max(10000),
        label: safeText(24).optional(),
      }),
    )
    .max(6)
    .default([]),
  show_grid: z.boolean().default(true),
});

/* 4 */
export const DrawVectorDiagramActionSchema = ActionBase.extend({
  type: z.literal("draw_vector_diagram"),
  title: safeText(60).optional(),
  space: z.object({
    x_range: Range,
    y_range: Range,
    show_axes: z.boolean().default(true),
    aspect: z.enum(["equal", "auto"]).default("equal"),
  }),
  vectors: z
    .array(
      z.object({
        id: LocalIdSchema,
        label: safeText(24).optional(),
        from: Point.default({ x: 0, y: 0 }),
        to: Point,
        ink: z.enum(["charcoal", "coral", "emerald"]).default("coral"),
        line: z.enum(["solid", "dashed"]).default("solid"),
      }),
    )
    .min(1)
    .max(8),
  points: z.array(z.object({ id: LocalIdSchema, pos: Point, label: safeText(24).optional() })).max(8).default([]),
  angles: z
    .array(z.object({ between: z.tuple([LocalIdSchema, LocalIdSchema]), label: safeText(16).optional() }))
    .max(3)
    .default([]),
});

/* 5 */
export const DrawTimelineActionSchema = ActionBase.extend({
  type: z.literal("draw_timeline"),
  orientation: z.enum(["horizontal", "vertical"]).default("horizontal"),
  events: z
    .array(
      z.object({
        id: LocalIdSchema,
        label: safeText(40),
        date_label: safeText(24),
        detail: safeText(100).optional(),
        emphasis: z.boolean().default(false),
      }),
    )
    .min(2)
    .max(10), // order in array = chronological order; client spaces evenly
});

/* 6 */
export const DrawFlowchartActionSchema = ActionBase.extend({
  type: z.literal("draw_flowchart"),
  direction: z.enum(["TB", "LR"]).default("TB"),
  nodes: z
    .array(
      z.object({
        id: LocalIdSchema,
        label: safeText(40),
        kind: z.enum(["start_end", "process", "decision", "io"]).default("process"),
      }),
    )
    .min(2)
    .max(12),
  edges: z.array(z.object({ from: LocalIdSchema, to: LocalIdSchema, label: safeText(20).optional() })).min(1).max(20),
});

/* 7 */
export const AnnotateTargetActionSchema = ActionBase.extend({
  type: z.literal("annotate_target"),
  target_id: LocalIdSchema, // id of an EARLIER action in the lesson
  target_part: LocalIdSchema.optional(), // e.g. a vector id / node id / event id / model id / point id inside the target
  kind: z.enum(["highlight", "underline", "circle", "arrow"]),
  note: safeText(80).optional(),
});

/* 8 */
export const SourceCitationActionSchema = ActionBase.extend({
  type: z.literal("source_citation"),
  page: PdfPageSchema, // rendered as clickable [PDF p. X]
  snippet: safeText(160).optional(),
});

const ChoiceId = z.enum(["a", "b", "c", "d"]);
const Choice = z.object({ id: ChoiceId, text: safeText(100) });

/* 9 */
export const CheckForUnderstandingActionSchema = ActionBase.extend({
  type: z.literal("check_for_understanding"),
  prompt: safeText(200),
  response_kind: z.enum(["free_text", "choice", "confirm"]),
  choices: z.array(Choice).min(2).max(4).optional(), // required iff response_kind === "choice"
  // NO answer key here: grading happens server-side against teacher_notes (D7).
});

const QuizQuestion = z.object({
  id: LocalIdSchema,
  prompt: safeText(200),
  choices: z.array(Choice).min(3).max(4),
  correct_choice_id: ChoiceId,
  explanation: safeText(200),
  trap_tag: safeText(60).optional(),
  source_page: PdfPageSchema.optional(),
});

/* 10 */
export const DiagnosticQuizActionSchema = ActionBase.extend({
  type: z.literal("diagnostic_quiz"),
  intro: safeText(120).optional(),
  questions: z.array(QuizQuestion).length(2), // exactly 2 (provider-schema friendly vs tuple)
});

/* 11 — NEW: fraction models (circle or bar). Layout engine computes all geometry. */
export const DrawFractionModelActionSchema = ActionBase.extend({
  type: z.literal("draw_fraction_model"),
  title: safeText(60).optional(),
  shape: z.enum(["circle", "bar"]).default("circle"),
  models: z
    .array(
      z.object({
        id: LocalIdSchema,
        numerator: z.number().int().min(0).max(LIMITS.MAX_FRACTION_DENOMINATOR),
        denominator: z.number().int().min(1).max(LIMITS.MAX_FRACTION_DENOMINATOR),
        /** When set, the model is re-cut into this many equal parts (dashed cut lines): equivalent fractions. */
        recut_denominator: z.number().int().min(2).max(LIMITS.MAX_FRACTION_DENOMINATOR).optional(),
        label: safeText(24).optional(),
        ink: z.enum(["charcoal", "coral", "emerald"]).default("coral"),
      }),
    )
    .min(1)
    .max(3),
});

/* 12 — NEW: plane geometry from logical coordinates (triangles, heights, right-angle marks). */
export const DrawGeometryActionSchema = ActionBase.extend({
  type: z.literal("draw_geometry"),
  title: safeText(60).optional(),
  space: z.object({ x_range: Range, y_range: Range }),
  points: z
    .array(z.object({ id: LocalIdSchema, pos: Point, label: safeText(8).optional() }))
    .min(2)
    .max(8),
  segments: z
    .array(
      z.object({
        id: LocalIdSchema,
        from: LocalIdSchema, // point id
        to: LocalIdSchema, // point id
        label: safeText(24).optional(),
        line: z.enum(["solid", "dashed"]).default("solid"), // dashed = height / helper line
        ink: z.enum(["charcoal", "coral", "emerald"]).default("charcoal"),
      }),
    )
    .min(1)
    .max(12),
  right_angles: z
    .array(z.object({ at: LocalIdSchema, between: z.tuple([LocalIdSchema, LocalIdSchema]) }))
    .max(3)
    .default([]),
});

export const CanvasActionSchema = z.discriminatedUnion("type", [
  WriteTextActionSchema,
  RenderLatexActionSchema,
  PlotFunctionActionSchema,
  DrawVectorDiagramActionSchema,
  DrawTimelineActionSchema,
  DrawFlowchartActionSchema,
  AnnotateTargetActionSchema,
  SourceCitationActionSchema,
  CheckForUnderstandingActionSchema,
  DiagnosticQuizActionSchema,
  DrawFractionModelActionSchema,
  DrawGeometryActionSchema,
]);

export type CanvasAction = z.infer<typeof CanvasActionSchema>;
export type CanvasActionType = CanvasAction["type"];
export type AnnotateTargetAction = z.infer<typeof AnnotateTargetActionSchema>;
export type SourceCitationAction = z.infer<typeof SourceCitationActionSchema>;
export const CANVAS_ACTION_TYPES = [
  "write_text",
  "render_latex",
  "plot_function",
  "draw_vector_diagram",
  "draw_timeline",
  "draw_flowchart",
  "annotate_target",
  "source_citation",
  "check_for_understanding",
  "diagnostic_quiz",
  "draw_fraction_model",
  "draw_geometry",
] as const satisfies readonly CanvasActionType[];
