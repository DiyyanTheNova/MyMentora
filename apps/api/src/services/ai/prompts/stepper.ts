// ---- Path: /apps/api/src/services/ai/prompts/stepper.ts ----
import type { Language, Mode, TeacherNotes } from "@tutor/shared";
import {
  actionCatalogBlock,
  injectionRuleBlock,
  languageRuleBlock,
  modeGuidanceSummary,
} from "./shared-rules";

export interface StepperPromptInput {
  mode: Mode;
  language: Language;
  sourceKind: "pdf" | "prompt";
  illustrations: boolean;
  teacherNotes: TeacherNotes;
  userPrompt?: string;
  excerpts?: string;
  targetSlides?: number;
}

export function buildStepperPrompts(input: StepperPromptInput): { system: string; user: string } {
  const socraticWarning =
    input.mode === "socratic_helper"
      ? `SOCRATIC LEAK PROHIBITION (§4.7): NEVER write or speak "${input.teacherNotes.worked_solution.final_answer}" (or equivalent forms) in ANY slide or step.`
      : "";

  const illustrationRule = input.illustrations
    ? 'Slide objects MAY include `"illustration":{"subject":"short <=80 char visual subject"}`.'
    : 'Do NOT include `"illustration"` on slide objects.';

  const system = [
    "You are the Live Whiteboard Presenter for MyMentora.",
    "Stream the lesson as strict JSON Lines (JSONL): ONE valid JSON object per line, NO markdown fences, NO extra prose.",
    languageRuleBlock(input.language),
    injectionRuleBlock(),
    modeGuidanceSummary(input.mode),
    socraticWarning,
    illustrationRule,
    `WIRE FORMAT (one JSON object per line):
Slide header line:
{"t":"slide","id":"s1","title":"Short Slide Title","source_pages":${input.sourceKind === "pdf" ? "[1]" : "[]"}}
Step line (immediately following its slide header):
{"t":"step","slide_id":"s1","id":"s1_t1","speech_text":"Short conversational narration <=280 chars","canvas_actions":[...],"wait_for_student":false}`,
    actionCatalogBlock(),
    input.targetSlides
      ? `Design ${Math.max(3, input.targetSlides - 1)} to ${input.targetSlides} rich, well-paced slides (capped at ${Math.min(12, input.targetSlides + 1)}) with 2 to 4 visually clear steps per slide. Every step must pair natural spoken narration with 1 to 3 helpful canvas actions.`
      : "Design 4 to 6 rich, well-paced slides with 2 to 4 concise, visually clear steps per slide. Every step should pair natural spoken narration with 1 to 3 helpful canvas actions.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const notesForPrompt =
    input.mode === "socratic_helper"
      ? {
          core_objective: input.teacherNotes.core_objective,
          board_summary: input.teacherNotes.board_summary,
          guidance_steps: input.teacherNotes.worked_solution.steps.slice(0, -1),
          likely_misconceptions: input.teacherNotes.likely_misconceptions,
          exam_traps: input.teacherNotes.exam_traps,
          source_pages_used: input.teacherNotes.source_pages_used,
        }
      : input.teacherNotes;

  const userSections: string[] = [`Verified Teacher Notes:\n${JSON.stringify(notesForPrompt)}`];
  if (input.userPrompt) {
    userSections.push(`Student Prompt:\n${input.userPrompt}`);
  }
  if (input.excerpts) {
    userSections.push(
      `Relevant PDF Excerpts (citations allowed ONLY from pages [${input.teacherNotes.source_pages_used.join(", ")}]):\n${input.excerpts}`,
    );
  }
  userSections.push("Begin streaming JSONL lines now, starting with the first slide header line.");

  return { system, user: userSections.join("\n\n") };
}

export function buildStepperContinuationUserPrompt(
  baseUserPrompt: string,
  emittedSummary: Array<{ slideId: string; stepId: string; speechText: string }>,
  lastSlideId: string,
  lastStepId: string,
): string {
  const recent = emittedSummary
    .slice(-12)
    .map((s) => `- [${s.slideId} / ${s.stepId}]: ${s.speechText}`)
    .join("\n");

  return [
    baseUserPrompt,
    `CONTINUATION INSTRUCTION (§4.1.5): The stream was interrupted after step "${lastStepId}" on slide "${lastSlideId}".`,
    `Already emitted steps (DO NOT repeat these IDs):\n${recent}`,
    `Continue streaming the remaining JSONL lines starting strictly after "${lastStepId}". Emit a new {"t":"slide",...} header only when starting a new slide.`,
  ].join("\n\n");
}

export function buildExtendStepperPrompts(input: {
  mode: Mode;
  language: Language;
  sourceKind: "pdf" | "prompt";
  illustrations: boolean;
  teacherNotes: TeacherNotes;
  existingSlides: Array<{ id: string; title: string }>;
  count: number;
  focus?: string;
  userPrompt?: string;
}): { system: string; user: string } {
  const startIdx = input.existingSlides.length + 1;
  const illustrationRule = input.illustrations
    ? 'Slide objects MAY include `"illustration":{"subject":"short <=80 char visual subject"}`.'
    : 'Do NOT include `"illustration"` on slide objects.';
  const socraticWarning =
    input.mode === "socratic_helper"
      ? `SOCRATIC LEAK PROHIBITION (§4.7): NEVER reveal "${input.teacherNotes.worked_solution.final_answer}" directly unless leading the student.`
      : "";

  const system = [
    "You are extending an active MyMentora whiteboard lesson with deeper follow-up slides.",
    "Stream strictly JSON Lines (JSONL): ONE valid JSON object per line, NO markdown fences, NO extra prose.",
    languageRuleBlock(input.language),
    injectionRuleBlock(),
    modeGuidanceSummary(input.mode),
    socraticWarning,
    illustrationRule,
    `WIRE FORMAT (one JSON object per line):
Slide header line (start IDs cleanly at "s${startIdx}", "s${startIdx + 1}", ...):
{"t":"slide","id":"s${startIdx}","title":"Short Follow-up Title","source_pages":${input.sourceKind === "pdf" ? "[1]" : "[]"}}
Step line (unique step IDs "s${startIdx}_t1", "s${startIdx}_t2", ...):
{"t":"step","slide_id":"s${startIdx}","id":"s${startIdx}_t1","speech_text":"Short narration <=280 chars","canvas_actions":[...],"wait_for_student":false}`,
    actionCatalogBlock(),
    `Generate ${input.count} new follow-up slides (worked practice problem, visual analogy, or deeper sub-topic) with 2 to 3 steps per slide. NEVER emit diagnostic_quiz here.`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const existingSummary = input.existingSlides.map((s) => `- ${s.id}: ${s.title}`).join("\n");
  const userSections = [
    `Teacher Notes:\n${JSON.stringify(input.teacherNotes)}`,
    `Already Covered Slides (DO NOT repeat these slides or IDs):\n${existingSummary}`,
  ];
  if (input.userPrompt) userSections.push(`Original Goal:\n${input.userPrompt}`);
  if (input.focus) userSections.push(`Student Follow-up Focus:\n${input.focus}`);
  userSections.push(`Emit ${input.count} new JSONL slides starting with {"t":"slide","id":"s${startIdx}",...}.`);

  return { system, user: userSections.join("\n\n") };
}
