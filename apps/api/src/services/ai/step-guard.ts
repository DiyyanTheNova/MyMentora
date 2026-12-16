// ---- Path: /apps/api/src/services/ai/step-guard.ts ----
import {
  CanvasActionSchema,
  LIMITS,
  Pass2LineSchema,
  SlideHeaderSchema,
  StepSchema,
  type CanvasAction,
  type Language,
  type Mode,
  type SlideHeader,
  type Step,
  type TeacherNotes,
} from "@tutor/shared";
import type { Logger } from "../../lib/logger";
import { stepLeaksFinalAnswer } from "./socratic";

export type GuardedEvent =
  | { kind: "slide"; slideIndex: number; slide: SlideHeader }
  | { kind: "step"; slideIndex: number; stepIndex: number; step: Step };

export interface StepGuardRejection {
  lineNumber: number;
  reason: string;
  detail?: string;
  rawPreview?: string;
}

export interface StepGuardOptions {
  mode: Mode;
  language: Language;
  sourceKind: "pdf" | "prompt";
  pageCount?: number;
  illustrations: boolean;
  teacherNotes: TeacherNotes;
  logger?: Logger;
  verboseDiagnostics?: boolean;
}

const CITATION_MARKER_RE = /\s*\[PDF\s*p\.?\s*\d{1,3}\]\s*/gi;
const ROMANIZED_BANGLA_RE =
  /\b(?:ekhane|korbo|kori|korte|bujhte|bujhso|tahole|amra|tumi|ami|keno|kivabe|dekhbo|ashole|shudhu|tarpor)\b/i;

/**
 * §4.4 step-guard language ratio check:
 * - bn: >= 70% Bangla-script letters in prose
 * - en: >= 90% Latin letters in prose
 * - banglish: Bangla script present AND no romanised-Bangla heuristics (D10)
 */
export function passesLanguageRatio(prose: string, language: Language): boolean {
  let banglaLetters = 0;
  let latinLetters = 0;

  for (const ch of prose) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x0980 && code <= 0x09ff) {
      banglaLetters += 1;
    } else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) {
      latinLetters += 1;
    }
  }

  const totalLetters = banglaLetters + latinLetters;
  if (totalLetters === 0) return true;

  if (language === "bn") {
    return banglaLetters / totalLetters >= 0.7;
  }
  if (language === "en") {
    return latinLetters / totalLetters >= 0.9;
  }
  return banglaLetters >= 1 && !ROMANIZED_BANGLA_RE.test(prose);
}

/** D26: assigns missing `at` values evenly across (0, 0.8]. */
export function assignActionTimings(
  actions: CanvasAction[],
  explicitAtIds?: ReadonlySet<string>,
): CanvasAction[] {
  const n = actions.length;
  if (n === 0) return [];
  return actions.map((action, idx) => {
    const keepExplicit = explicitAtIds
      ? explicitAtIds.has(action.id)
      : typeof action.at === "number" && Number.isFinite(action.at) && action.at > 0;
    if (keepExplicit && typeof action.at === "number" && Number.isFinite(action.at)) {
      return action;
    }
    const at = Number((((idx + 1) / (n + 1)) * 0.8).toFixed(3));
    return { ...action, at };
  });
}

function stripCitationMarkers(text: string): string {
  return text.replace(CITATION_MARKER_RE, " ").replace(/\s{2,}/g, " ").trim();
}

/**
 * §4.4 & §4.7 stateful gatekeeper for Pass 2 JSONL output.
 * Repairs missing `at` timings, strips `[PDF p. X]` markers from prose, drops individually
 * broken actions while preserving valid steps, and logs detailed rejection reasons in dev.
 */
export class StepGuard {
  private readonly slideIds = new Set<string>();
  private readonly stepIds = new Set<string>();
  private readonly stepSlideById = new Map<string, string>();
  private readonly actionIds = new Set<string>();
  private readonly slideIndexById = new Map<string, number>();
  private readonly stepCountBySlide = new Map<string, number>();
  private currentSlideId: string | null = null;
  private checkCount = 0;
  private quizCount = 0;
  private lineCounter = 0;

  readonly emittedSummary: Array<{ slideId: string; stepId: string; speechText: string }> = [];
  readonly rejections: StepGuardRejection[] = [];

  constructor(private readonly opts: StepGuardOptions) {}

  private reject(reason: string, detail?: string, rawObj?: unknown): null {
    const rawPreview =
      rawObj !== undefined
        ? (() => {
            try {
              return JSON.stringify(rawObj).slice(0, 180);
            } catch {
              return "[unserializable]";
            }
          })()
        : undefined;

    const entry: StepGuardRejection = {
      lineNumber: this.lineCounter,
      reason,
      ...(detail ? { detail } : {}),
      ...(rawPreview ? { rawPreview } : {}),
    };
    this.rejections.push(entry);

    if (this.opts.verboseDiagnostics) {
      this.opts.logger?.warn(entry, "step_guard.rejected");
    } else {
      this.opts.logger?.debug(entry, "step_guard.rejected");
    }
    return null;
  }

  diagnosticSummary(): string {
    if (this.rejections.length === 0) return "no_lines_received";
    return this.rejections
      .slice(0, 5)
      .map((r) => `line ${r.lineNumber} [${r.reason}]${r.detail ? `: ${r.detail}` : ""}`)
      .join(" | ");
  }

  private collectExplicitAtIds(rawObj: unknown): Set<string> {
    const explicit = new Set<string>();
    if (typeof rawObj !== "object" || rawObj === null) return explicit;
    const rawActions = (rawObj as { canvas_actions?: unknown }).canvas_actions;
    if (!Array.isArray(rawActions)) return explicit;
    for (const a of rawActions) {
      if (
        typeof a === "object" &&
        a !== null &&
        typeof (a as { id?: unknown }).id === "string" &&
        typeof (a as { at?: unknown }).at === "number" &&
        Number.isFinite((a as { at: number }).at)
      ) {
        explicit.add((a as { id: string }).id);
      }
    }
    return explicit;
  }

  acceptRaw(rawObj: unknown): GuardedEvent | null {
    this.lineCounter += 1;

    const direct = Pass2LineSchema.safeParse(rawObj);
    if (direct.success) {
      return direct.data.t === "slide"
        ? this.acceptSlide(direct.data)
        : this.acceptStepCandidate(direct.data, rawObj);
    }

    if (typeof rawObj === "object" && rawObj !== null) {
      const tag = (rawObj as { t?: unknown }).t;
      if (tag === "slide") {
        return this.salvageSlide(rawObj as Record<string, unknown>);
      }
      if (tag === "step") {
        return this.salvageStep(rawObj as Record<string, unknown>);
      }
    }

    const issueSummary = direct.error.issues
      .slice(0, 4)
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ");
    return this.reject("schema_validation_failed", issueSummary, rawObj);
  }

  private acceptSlide(rawSlide: SlideHeader): GuardedEvent | null {
    if (this.slideIds.has(rawSlide.id)) {
      return this.reject("duplicate_slide_id", rawSlide.id);
    }
    if (this.slideIndexById.size >= LIMITS.MAX_SLIDES) {
      return this.reject("max_slides_exceeded", rawSlide.id);
    }

    const allowedPages = new Set(this.opts.teacherNotes.source_pages_used);
    const filteredPages =
      this.opts.sourceKind === "pdf"
        ? rawSlide.source_pages.filter(
            (p) => allowedPages.has(p) && (!this.opts.pageCount || p <= this.opts.pageCount),
          )
        : [];

    const cleanedHeader = SlideHeaderSchema.safeParse({
      id: rawSlide.id,
      title: stripCitationMarkers(rawSlide.title),
      source_pages: filteredPages,
      ...(this.opts.illustrations && rawSlide.illustration
        ? { illustration: rawSlide.illustration }
        : {}),
    });

    if (!cleanedHeader.success) {
      return this.reject(
        "slide_header_invalid",
        cleanedHeader.error.issues.map((i) => i.message).join("; "),
      );
    }

    const slideIndex = this.slideIndexById.size;
    this.slideIds.add(cleanedHeader.data.id);
    this.slideIndexById.set(cleanedHeader.data.id, slideIndex);
    this.stepCountBySlide.set(cleanedHeader.data.id, 0);
    this.currentSlideId = cleanedHeader.data.id;

    return { kind: "slide", slideIndex, slide: cleanedHeader.data };
  }

  private salvageSlide(raw: Record<string, unknown>): GuardedEvent | null {
    const id = typeof raw.id === "string" ? raw.id : "";
    const title = typeof raw.title === "string" ? raw.title : "";
    const rawPages = Array.isArray(raw.source_pages)
      ? raw.source_pages.filter((p): p is number => typeof p === "number" && Number.isInteger(p))
      : [];
    const allowedPages = new Set(this.opts.teacherNotes.source_pages_used);
    const filteredPages =
      this.opts.sourceKind === "pdf"
        ? rawPages.filter((p) => allowedPages.has(p) && (!this.opts.pageCount || p <= this.opts.pageCount))
        : [];
    const illustration =
      this.opts.illustrations &&
      typeof raw.illustration === "object" &&
      raw.illustration !== null &&
      typeof (raw.illustration as { subject?: unknown }).subject === "string"
        ? { subject: (raw.illustration as { subject: string }).subject }
        : undefined;

    const candidate = SlideHeaderSchema.safeParse({
      id,
      title: stripCitationMarkers(title),
      source_pages: filteredPages,
      ...(illustration ? { illustration } : {}),
    });
    if (!candidate.success) {
      return this.reject(
        "slide_header_invalid",
        candidate.error.issues.map((i) => i.message).join("; "),
        raw,
      );
    }
    return this.acceptSlide(candidate.data);
  }

  private salvageStep(raw: Record<string, unknown>): GuardedEvent | null {
    const rawActions = Array.isArray(raw.canvas_actions) ? raw.canvas_actions : [];
    const validActions: CanvasAction[] = [];

    for (const candidate of rawActions) {
      const parsedAction = CanvasActionSchema.safeParse(candidate);
      if (parsedAction.success) {
        validActions.push(parsedAction.data);
      } else {
        this.opts.logger?.debug(
          {
            lineNumber: this.lineCounter,
            issue: parsedAction.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
          },
          "step_guard.dropped_invalid_action",
        );
      }
    }

    const hasBlocking = validActions.some(
      (a) => a.type === "check_for_understanding" || a.type === "diagnostic_quiz",
    );

    const rawSpeech = typeof raw.speech_text === "string" ? raw.speech_text.trim() : "";
    const clippedSpeech =
      rawSpeech.length > LIMITS.SPEECH_TEXT_MAX
        ? `${rawSpeech.slice(0, LIMITS.SPEECH_TEXT_MAX - 1).trim()}…`
        : rawSpeech;

    return this.acceptStepCandidate(
      {
        slide_id: typeof raw.slide_id === "string" ? raw.slide_id : this.currentSlideId ?? "",
        id: typeof raw.id === "string" ? raw.id : "",
        speech_text: clippedSpeech,
        ...(typeof raw.tts_text === "string" ? { tts_text: raw.tts_text } : {}),
        canvas_actions: validActions,
        wait_for_student: hasBlocking,
      },
      raw,
    );
  }

  private acceptStepCandidate(
    candidate: {
      slide_id: string;
      id: string;
      speech_text: string;
      tts_text?: string;
      canvas_actions: CanvasAction[];
      wait_for_student: boolean;
    },
    rawObj?: unknown,
  ): GuardedEvent | null {
    const slideId = candidate.slide_id || this.currentSlideId;
    if (!slideId || !this.slideIndexById.has(slideId)) {
      return this.reject("unknown_slide_id", candidate.slide_id || "(missing)", rawObj);
    }
    const slideIndex = this.slideIndexById.get(slideId);
    const stepIndex = this.stepCountBySlide.get(slideId);
    if (slideIndex === undefined || stepIndex === undefined) {
      return this.reject("unknown_slide_id", slideId, rawObj);
    }
    if (stepIndex >= LIMITS.MAX_STEPS_PER_SLIDE) {
      return this.reject("max_steps_per_slide_exceeded", candidate.id, rawObj);
    }

    let stepId = candidate.id;
    if (!stepId || this.stepIds.has(stepId)) {
      if (stepId && this.stepSlideById.get(stepId) === slideId) {
        return this.reject("duplicate_step_id", candidate.id, rawObj);
      }
      const base = stepId || "step";
      let repaired = `${base}_${slideIndex}_${stepIndex}`;
      if (this.stepIds.has(repaired)) repaired = `${repaired}_${this.lineCounter}`;
      this.opts.logger?.debug(
        { lineNumber: this.lineCounter, originalId: candidate.id, repairedId: repaired },
        "step_guard.repaired_duplicate_step_id",
      );
      stepId = repaired;
    }

    const cleanedSpeech = stripCitationMarkers(candidate.speech_text);
    const cleanedTts = candidate.tts_text ? stripCitationMarkers(candidate.tts_text) : undefined;

    if (!cleanedSpeech) {
      return this.reject("empty_speech_text", candidate.id, rawObj);
    }

    if (!passesLanguageRatio(cleanedSpeech, this.opts.language)) {
      return this.reject(
        "language_ratio_mismatch",
        `${this.opts.language}: ${cleanedSpeech.slice(0, 60)}`,
        rawObj,
      );
    }

    const allowedPages = new Set(this.opts.teacherNotes.source_pages_used);
    const keptActions: CanvasAction[] = [];

    for (const action of candidate.canvas_actions) {
      if (this.actionIds.has(action.id)) {
        this.opts.logger?.debug({ actionId: action.id }, "step_guard.dropped_duplicate_action_id");
        continue;
      }
      if (action.type === "annotate_target" && !this.actionIds.has(action.target_id)) {
        this.opts.logger?.debug({ targetId: action.target_id }, "step_guard.dropped_dangling_annotate");
        continue;
      }
      if (action.type === "source_citation") {
        if (this.opts.sourceKind !== "pdf") continue;
        if (this.opts.pageCount && action.page > this.opts.pageCount) continue;
        if (!allowedPages.has(action.page)) continue;
      }
      if (action.type === "diagnostic_quiz") {
        if (this.opts.mode !== "exam_prep" || this.quizCount >= 1) continue;
      }
      if (action.type === "check_for_understanding") {
        if (this.opts.mode !== "socratic_helper" && this.checkCount >= 2) continue;
      }
      keptActions.push(action);
    }

    const explicitAtIds = this.collectExplicitAtIds(rawObj);
    const timedActions = assignActionTimings(keptActions, explicitAtIds).slice(
      0,
      LIMITS.MAX_ACTIONS_PER_STEP,
    );
    const hasBlocking = timedActions.some(
      (a) => a.type === "check_for_understanding" || a.type === "diagnostic_quiz",
    );

    const validated = StepSchema.safeParse({
      id: stepId,
      speech_text: cleanedSpeech,
      ...(cleanedTts ? { tts_text: cleanedTts } : {}),
      canvas_actions: timedActions,
      wait_for_student: hasBlocking,
    });

    if (!validated.success) {
      return this.reject(
        "step_schema_failed",
        validated.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
        rawObj,
      );
    }

    if (
      this.opts.mode === "socratic_helper" &&
      stepLeaksFinalAnswer(validated.data, this.opts.teacherNotes.worked_solution.final_answer)
    ) {
      return this.reject("socratic_final_answer_leak", candidate.id, rawObj);
    }

    this.stepIds.add(validated.data.id);
    this.stepSlideById.set(validated.data.id, slideId);
    for (const a of validated.data.canvas_actions) {
      this.actionIds.add(a.id);
      if (a.type === "check_for_understanding") this.checkCount += 1;
      if (a.type === "diagnostic_quiz") this.quizCount += 1;
    }
    this.stepCountBySlide.set(slideId, stepIndex + 1);
    this.emittedSummary.push({
      slideId,
      stepId: validated.data.id,
      speechText: validated.data.speech_text,
    });

    return { kind: "step", slideIndex, stepIndex, step: validated.data };
  }

  get totalChecks(): number {
    return this.checkCount;
  }

  get totalQuizzes(): number {
    return this.quizCount;
  }
}
