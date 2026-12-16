// ---- Path: /apps/api/src/services/ai/pass2-stepper.ts ----
import type { Language, Mode, Slide, TeacherNotes } from "@tutor/shared";
import type { Logger } from "../../lib/logger";
import { JsonlParser } from "./jsonl-parser";
import { ProviderError } from "./provider";
import { buildExtendStepperPrompts, buildStepperContinuationUserPrompt, buildStepperPrompts } from "./prompts/stepper";
import type { AiRouter } from "./router";
import { StepGuard, type GuardedEvent } from "./step-guard";

export interface RunStepperArgs {
  router: AiRouter;
  logger: Logger;
  mode: Mode;
  language: Language;
  sourceKind: "pdf" | "prompt";
  pageCount?: number;
  illustrations: boolean;
  teacherNotes: TeacherNotes;
  userPrompt?: string;
  excerpts?: string;
  verboseDiagnostics?: boolean;
  targetSlides?: number;
  onEvent?: (event: GuardedEvent) => Promise<void> | void;
  signal?: AbortSignal;
}

export interface RunStepperResult {
  slides: Slide[];
  totalSteps: number;
  usedEntries: string[];
}

function validateModeCompleteness(mode: Mode, slides: Slide[], guard: StepGuard): string | null {
  if (slides.length === 0) return "no_slides_emitted";
  if (slides.some((s) => s.steps.length === 0)) return "empty_slide_without_steps";

  if (mode === "socratic_helper" && guard.totalChecks < 1) {
    return "socratic_missing_check_for_understanding";
  }

  if (mode === "exam_prep") {
    const lastSlide = slides[slides.length - 1];
    const lastStep = lastSlide?.steps[lastSlide.steps.length - 1];
    const lastAction = lastStep?.canvas_actions[lastStep.canvas_actions.length - 1];
    if (guard.totalQuizzes !== 1 || lastAction?.type !== "diagnostic_quiz") {
      return "exam_prep_missing_final_diagnostic_quiz";
    }
  }
  return null;
}

/**
 * §4.2 R4, §4.3 step 6 & §4.4:
 * Streams JSONL from `fast` chain -> JsonlParser -> StepGuard -> `onEvent`.
 * If `fast` fails or produces invalid/incomplete steps, retries ONCE on `fast` with
 * repair guidance, then escalates ONCE to `strong` (`R7`).
 */
export async function runPass2Stepper(args: RunStepperArgs): Promise<RunStepperResult> {
  const basePrompts = buildStepperPrompts({
    mode: args.mode,
    language: args.language,
    sourceKind: args.sourceKind,
    illustrations: args.illustrations,
    teacherNotes: args.teacherNotes,
    ...(args.userPrompt ? { userPrompt: args.userPrompt } : {}),
    ...(args.excerpts ? { excerpts: args.excerpts } : {}),
    ...(args.targetSlides !== undefined ? { targetSlides: args.targetSlides } : {}),
  });

  const guard = new StepGuard({
    mode: args.mode,
    language: args.language,
    sourceKind: args.sourceKind,
    ...(args.pageCount !== undefined ? { pageCount: args.pageCount } : {}),
    illustrations: args.illustrations,
    teacherNotes: args.teacherNotes,
    logger: args.logger,
    verboseDiagnostics: Boolean(args.verboseDiagnostics),
  });

  const slides: Slide[] = [];
  const usedEntries = new Set<string>();
  let totalSteps = 0;

  const handleParsedObject = async (obj: unknown): Promise<void> => {
    const guarded = guard.acceptRaw(obj);
    if (!guarded) return;

    if (guarded.kind === "slide") {
      slides.push({ ...guarded.slide, steps: [] });
      await args.onEvent?.(guarded);
    } else {
      const targetSlide = slides[guarded.slideIndex];
      if (!targetSlide) return;
      targetSlide.steps.push(guarded.step);
      totalSteps += 1;
      await args.onEvent?.(guarded);
    }
  };

  const runAttempt = async (tier: "fast" | "strong", repairNote?: string): Promise<void> => {
    const parser = new JsonlParser();
    const initialUserText = repairNote
      ? `${basePrompts.user}\n\nREPAIR INSTRUCTION: ${repairNote}`
      : basePrompts.user;

    const stream = args.router.streamText({
      role: tier === "fast" ? "stepper" : "escalation",
      tier,
      system: basePrompts.system,
      parts: [{ kind: "text", text: initialUserText }],
      buildContinuationParts: () => {
        const last = guard.emittedSummary[guard.emittedSummary.length - 1];
        if (!last) return null;
        return [
          {
            kind: "text",
            text: buildStepperContinuationUserPrompt(
              basePrompts.user,
              guard.emittedSummary,
              last.slideId,
              last.stepId,
            ),
          },
        ];
      },
      ...(args.signal ? { signal: args.signal } : {}),
    });

    for await (const { chunk, entry } of stream) {
      usedEntries.add(entry);
      const { items } = parser.push(chunk);
      for (const item of items) {
        await handleParsedObject(item);
      }
    }

    const flushed = parser.flush();
    for (const item of flushed.items) {
      await handleParsedObject(item);
    }
  };

  // Attempt 1: fast chain
  try {
    await runAttempt("fast");
  } catch (err) {
    args.logger.warn(
      { err: err instanceof Error ? err.message : "fast_stream_error", stepsSoFar: totalSteps },
      "stepper.fast_attempt_1_failed",
    );
  }

  let completenessError = validateModeCompleteness(args.mode, slides, guard);

  const buildContinuationFix = (last: { slideId: string; stepId: string }, reason: string): string => {
    const extra =
      reason === "exam_prep_missing_final_diagnostic_quiz"
        ? ` Emit ONLY 1 new step on slide "${last.slideId}" with a brand-new step id and a "check_for_understanding" canvas_action (2-4 concise options + prompt).`
        : "";
    return `Do NOT repeat existing slides or steps. Continue strictly after step "${last.stepId}" on slide "${last.slideId}" to satisfy: ${reason}.${extra}`;
  };

  // Attempt 2: retry once on fast chain with diagnostic repair note
  if (completenessError !== null && args.router.hasAvailableEntries("fast")) {
    const last = guard.emittedSummary[guard.emittedSummary.length - 1];
    const repairContext = last
      ? buildContinuationFix(last, completenessError)
      : `Previous output was rejected (${completenessError}; ${guard.diagnosticSummary()}). Emit valid JSONL starting with {"t":"slide","id":"s1",...} followed by {"t":"step","slide_id":"s1",...}.`;

    args.logger.info(
      { completenessError, diagnostics: guard.diagnosticSummary() },
      "stepper.retrying_fast",
    );
    try {
      await runAttempt("fast", repairContext);
      completenessError = validateModeCompleteness(args.mode, slides, guard);
    } catch (err) {
      args.logger.warn(
        { err: err instanceof Error ? err.message : "fast_retry_error" },
        "stepper.fast_attempt_2_failed",
      );
    }
  }

  // Attempt 3 (R7): escalate once to strong chain
  if (completenessError !== null && args.router.hasAvailableEntries("strong")) {
    const last = guard.emittedSummary[guard.emittedSummary.length - 1];
    const escalationContext = last
      ? buildContinuationFix(last, completenessError)
      : `Emit complete valid JSONL lines starting with {"t":"slide","id":"s1",...} and {"t":"step","slide_id":"s1",...} (${completenessError}).`;

    args.logger.info(
      { completenessError, diagnostics: guard.diagnosticSummary() },
      "stepper.escalating_to_strong",
    );
    try {
      await runAttempt("strong", escalationContext);
      completenessError = validateModeCompleteness(args.mode, slides, guard);
    } catch (err) {
      if (totalSteps === 0) {
        if (err instanceof ProviderError) throw err;
        throw new ProviderError(
          "invalid_output",
          200,
          undefined,
          `stepper produced no valid steps (${guard.diagnosticSummary()})`,
        );
      }
    }
  }

  if (totalSteps === 0 || completenessError !== null) {
    const diag = guard.diagnosticSummary();
    args.logger.error({ completenessError, totalSteps, diagnostics: diag }, "stepper.failed");
    throw new ProviderError(
      "invalid_output",
      200,
      undefined,
      `stepper produced no valid steps (${completenessError ?? "empty"}: ${diag})`,
    );
  }

  const usedList = [...usedEntries];
  if (process.env.NODE_ENV !== "production" && usedList.length > 0) {
    console.info(`[AI ROUTE] pass=2 entries=${usedList.join(",")} steps=${totalSteps}`);
  }
  return {
    slides,
    totalSteps,
    usedEntries: usedList,
  };
}

/** Lightweight follow-up slide generator for POST /v1/lessons/:lessonId/extend. */
export async function runPass2ExtendSlides(args: {
  router: AiRouter;
  logger: Logger;
  mode: Mode;
  language: Language;
  sourceKind: "pdf" | "prompt";
  pageCount?: number;
  illustrations: boolean;
  teacherNotes: TeacherNotes;
  existingSlides: Slide[];
  count: number;
  focus?: string;
  userPrompt?: string;
  signal?: AbortSignal;
}): Promise<Slide[]> {
  const prompts = buildExtendStepperPrompts({
    mode: args.mode,
    language: args.language,
    sourceKind: args.sourceKind,
    illustrations: args.illustrations,
    teacherNotes: args.teacherNotes,
    existingSlides: args.existingSlides.map((s) => ({ id: s.id, title: s.title })),
    count: args.count,
    ...(args.focus ? { focus: args.focus } : {}),
    ...(args.userPrompt ? { userPrompt: args.userPrompt } : {}),
  });

  const guard = new StepGuard({
    mode: args.mode,
    language: args.language,
    sourceKind: args.sourceKind,
    ...(args.pageCount !== undefined ? { pageCount: args.pageCount } : {}),
    illustrations: args.illustrations,
    teacherNotes: args.teacherNotes,
    logger: args.logger,
    verboseDiagnostics: true,
  });

  const slides: Slide[] = [];
  const accept = (obj: unknown) => {
    const g = guard.acceptRaw(obj);
    if (!g) return;
    if (g.kind === "slide") {
      if (slides.length < args.count) slides.push({ ...g.slide, steps: [] });
    } else {
      const target = slides[g.slideIndex];
      if (target) target.steps.push(g.step);
    }
  };

  for (const tier of ["fast", "strong"] as const) {
    if (!args.router.hasAvailableEntries(tier)) continue;
    const parser = new JsonlParser();
    try {
      const stream = args.router.streamText({
        role: tier === "fast" ? "stepper" : "escalation",
        tier,
        system: prompts.system,
        parts: [{ kind: "text", text: prompts.user }],
        ...(args.signal ? { signal: args.signal } : {}),
      });
      for await (const { chunk } of stream) {
        for (const item of parser.push(chunk).items) accept(item);
      }
      for (const item of parser.flush().items) accept(item);
    } catch (err) {
      args.logger.warn({ tier, err: err instanceof Error ? err.message : "extend_error" }, "stepper.extend_failed");
    }
    const valid = slides.filter((s) => s.steps.length > 0);
    if (valid.length > 0) return valid;
  }

  throw new ProviderError("unavailable", 503, undefined, "extend_slides_unavailable");
}
