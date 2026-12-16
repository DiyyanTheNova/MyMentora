// ---- Path: /apps/api/src/services/ai/pass1-planner.ts ----
import { TeacherNotesSchema, type Language, type Mode, type TeacherNotes } from "@tutor/shared";
import type { Logger } from "../../lib/logger";
import { ProviderError } from "./provider";
import { buildPlannerPrompts } from "./prompts/planner";
import type { AiRouter, ModelAttemptTrace } from "./router";
import { sanitizeSocraticTeacherNotes } from "./socratic";

export interface RunPlannerArgs {
  router: AiRouter;
  logger: Logger;
  mode: Mode;
  language: Language;
  sourceKind: "pdf" | "prompt";
  userPrompt?: string;
  spotlightedChunks?: string;
  availablePages?: number[];
  maxInputChars?: number;
  signal?: AbortSignal;
}

export interface RunPlannerResult {
  notes: TeacherNotes;
  traces: ModelAttemptTrace[];
}

/**
 * §4.2 R1 & §4.3 step 5:
 * Calls strong chain -> validates TeacherNotesSchema -> verifies `worked_solution.verification.passed`.
 * Saved ONLY to `lesson_private`.
 */
export async function runPass1Planner(args: RunPlannerArgs): Promise<RunPlannerResult> {
  const maxChars = args.maxInputChars ?? 10_000;
  const cappedChunks =
    args.spotlightedChunks && args.spotlightedChunks.length > maxChars
      ? args.spotlightedChunks.slice(0, maxChars)
      : args.spotlightedChunks;

  const { system, user } = buildPlannerPrompts({
    mode: args.mode,
    language: args.language,
    sourceKind: args.sourceKind,
    ...(args.userPrompt ? { userPrompt: args.userPrompt } : {}),
    ...(cappedChunks ? { spotlightedChunks: cappedChunks } : {}),
    ...(args.availablePages ? { availablePages: args.availablePages } : {}),
  });

  const allTraces: ModelAttemptTrace[] = [];

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const res = await args.router.generateObject({
      role: "planner",
      tier: "strong",
      system,
      parts: [
        {
          kind: "text",
          text:
            attempt === 0
              ? user
              : `${user}\n\nYour previous solution failed self-verification. Re-solve carefully from scratch and ensure worked_solution.verification.passed is true.`,
        },
      ],
      schema: TeacherNotesSchema,
      ...(args.signal ? { signal: args.signal } : {}),
    });

    allTraces.push(...res.traces);

    let notes = res.value;
    if (args.sourceKind === "pdf" && args.availablePages && args.availablePages.length > 0) {
      const validSet = new Set(args.availablePages);
      const filteredPages = notes.source_pages_used.filter((p) => validSet.has(p));
      const fallbackPages = filteredPages.length > 0 ? filteredPages : args.availablePages.slice(0, 4);
      notes = {
        ...notes,
        source_pages_used: fallbackPages,
        exam_traps: notes.exam_traps.map((t) =>
          t.source_page && !fallbackPages.includes(t.source_page)
            ? { trap: t.trap, how_to_avoid: t.how_to_avoid }
            : t,
        ),
      };
    } else if (args.sourceKind === "prompt") {
      notes = {
        ...notes,
        source_pages_used: [],
        exam_traps: notes.exam_traps.map((t) => ({ trap: t.trap, how_to_avoid: t.how_to_avoid })),
      };
    }

    if (args.mode === "socratic_helper") {
      notes = sanitizeSocraticTeacherNotes(notes);
    }

    if (notes.worked_solution.verification.passed) {
      const okTrace = res.traces.find((t) => t.ok);
      if (process.env.NODE_ENV !== "production" && okTrace) {
        console.info(`[AI ROUTE] pass=1 entry=${okTrace.entry} latencyMs=${okTrace.latencyMs}`);
      }
      return { notes, traces: allTraces };
    }

    args.logger.warn({ attempt }, "planner.verification_failed");
  }

  throw new ProviderError("invalid_output", 200, undefined, "planner_verification_failed");
}
