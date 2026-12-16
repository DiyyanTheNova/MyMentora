// ---- Path: /apps/api/src/services/ai/prompts/socratic.ts ----
import { LIMITS, type Language, type TeacherNotes } from "@tutor/shared";
import { actionCatalogBlock, injectionRuleBlock, languageRuleBlock } from "./shared-rules";

export function buildSocraticReplyPrompts(args: {
  language: Language;
  hintLevel: number;
  notes: TeacherNotes;
  studentReply: string;
  stepContext: string;
}): { system: string; user: string } {
  const levelInstruction =
    args.hintLevel <= 1
      ? "Hint Level 1 (Nudge): Give a gentle conceptual nudge or ask a guiding sub-question. Do NOT set up equations or reveal the answer."
      : args.hintLevel === 2
        ? "Hint Level 2 (Targeted Hint): Point out the specific formula, property, or misconception needed next. Do NOT compute the final answer."
        : "Hint Level 3 (Setup Complete): Show the setup up to the final arithmetic/algebraic evaluation, leaving the final step for the student.";

  const system = [
    "You are a Socratic AI Whiteboard Tutor.",
    languageRuleBlock(args.language),
    injectionRuleBlock(),
    levelInstruction,
    `CRITICAL GUARD (§4.7): NEVER write, speak, or hint the exact final answer ("${args.notes.worked_solution.final_answer}").`,
    `Output 1 to 2 JSONL lines:
{"t":"step","id":"qa_t1","speech_text":"<=280 chars","canvas_actions":[...],"wait_for_student":false}
Followed by one meta line:
{"t":"meta","expects_reply":true,"resolved":false}
Set "resolved":true and "expects_reply":false ONLY if the student's reply already correctly solved the problem.`,
    `Keep total steps <= ${LIMITS.QA_MAX_STEPS}. Never emit check_for_understanding, diagnostic_quiz, or annotate_target in Q&A steps.`,
    actionCatalogBlock(),
  ].join("\n\n");

  const user = [
    `Current Board Context:\n${args.stepContext}`,
    `Misconceptions to watch for:\n${JSON.stringify(args.notes.likely_misconceptions)}`,
    `Student Reply:\n${args.studentReply}`,
  ].join("\n\n");

  return { system, user };
}
