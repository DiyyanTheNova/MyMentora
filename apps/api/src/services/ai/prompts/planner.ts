// ---- Path: /apps/api/src/services/ai/prompts/planner.ts ----
import { LIMITS, type Language, type Mode } from "@tutor/shared";
import { injectionRuleBlock, languageRuleBlock, modeGuidanceSummary } from "./shared-rules";

export interface PlannerPromptInput {
  mode: Mode;
  language: Language;
  sourceKind: "pdf" | "prompt";
  userPrompt?: string;
  spotlightedChunks?: string;
  availablePages?: number[];
}

export function buildPlannerPrompts(input: PlannerPromptInput): { system: string; user: string } {
  const system = [
    "You are the Master Curriculum Planner for MyMentora, an interactive AI whiteboard tutor.",
    "Produce a verified, self-contained JSON TeacherNotes object that Pass 2 will turn into a visual whiteboard lesson.",
    languageRuleBlock(input.language),
    injectionRuleBlock(),
    modeGuidanceSummary(input.mode),
    `OUTPUT JSON SCHEMA (strict JSON object, no markdown fences):
{
  "core_objective": "string (1..300 chars)",
  "board_summary": "string (slide-by-slide outline, STRICTLY <= ${LIMITS.BOARD_SUMMARY_MAX_TOKENS} tokens / <= 900 chars; in socratic_helper mode NEVER include the final answer)",
  "worked_solution": {
    "steps": [
      { "n": 1, "explanation": "string (1..400 chars)", "result": "optional string (1..120 chars)" }
    ],
    "final_answer": "string (1..300 chars — exact verified answer or core takeaway)",
    "verification": {
      "method": "independent_resolve | back_substitution | dimensional_check | source_cited",
      "passed": true,
      "notes": "string (1..300 chars showing how you double-checked the solution)"
    }
  },
  "likely_misconceptions": [
    { "misconception": "string (<=200)", "why_it_happens": "string (<=200)", "correction": "string (<=240)" }
  ],
  "exam_traps": [
    { "trap": "string (<=200)", "how_to_avoid": "string (<=240)", "source_page": 1 }
  ],
  "source_pages_used": [1, 2]
}`,
    input.sourceKind === "pdf"
      ? `For PDF lessons, source_pages_used MUST contain only valid page numbers from [${(input.availablePages ?? []).join(", ")}], and every exam_traps[].source_page (if present) must be in source_pages_used.`
      : 'For prompt-only lessons, set "source_pages_used": [] and omit "source_page" from exam_traps.',
    "You MUST independently verify worked_solution before setting verification.passed = true.",
  ].join("\n\n");

  const userParts: string[] = [];
  if (input.userPrompt) {
    userParts.push(`Student Goal / Question:\n${input.userPrompt}`);
  }
  if (input.spotlightedChunks) {
    userParts.push(`Study Material Excerpts:\n${input.spotlightedChunks}`);
  }
  if (userParts.length === 0) {
    userParts.push("Create a clear, structured lesson based on the provided study material.");
  }

  return { system, user: userParts.join("\n\n") };
}
