// ---- Path: /packages/shared/test/fixtures.ts ----
import type { Mode } from "../src";

export const LESSON_ID = "11111111-1111-4111-8111-111111111111";
export const REQUEST_ID = "22222222-2222-4222-8222-222222222222";

export const NOTES = {
  core_objective: "Factor a quadratic.",
  board_summary: "BOARD-SECRET-SUMMARY",
  worked_solution: {
    steps: [{ n: 1, explanation: "Find two numbers that multiply to 6 and add to 5." }],
    final_answer: "SECRET-ANSWER x = -2 or x = -3",
    verification: { method: "back_substitution", passed: true, notes: "Checked by substitution." },
  },
  likely_misconceptions: [],
  exam_traps: [],
  source_pages_used: [] as number[],
};

const quizQuestion = (id: string) => ({
  id,
  prompt: "Pick one",
  choices: [
    { id: "a", text: "One" },
    { id: "b", text: "Two" },
    { id: "c", text: "Three" },
  ],
  correct_choice_id: "b",
  explanation: "Because two.",
});

export const STEP_TEXT = {
  id: "t1",
  speech_text: "Let us start.",
  canvas_actions: [{ id: "a1", type: "write_text", text: "Solve x^2+5x+6=0", style: "problem_setup" }],
};

export const STEP_ANNOTATE = {
  id: "t2",
  speech_text: "Look here.",
  canvas_actions: [{ id: "a2", type: "annotate_target", target_id: "a1", kind: "underline" }],
};

export const stepCheck = (n: number) => ({
  id: `tc${n}`,
  speech_text: "Can you factor it?",
  canvas_actions: [{ id: `ac${n}`, type: "check_for_understanding", prompt: "What are the factors?", response_kind: "free_text" }],
  wait_for_student: true,
});

export const stepQuiz = (n: number) => ({
  id: `tq${n}`,
  speech_text: "Quick quiz.",
  canvas_actions: [{ id: `aq${n}`, type: "diagnostic_quiz", questions: [quizQuestion("q1"), quizQuestion("q2")] }],
  wait_for_student: true,
});

export function protocolFrom(mode: Mode, steps: unknown[], extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema_version: "1.0",
    lesson_id: LESSON_ID,
    mode,
    language: "en",
    title: "Quadratics",
    source: { kind: "prompt" },
    teacher_notes: NOTES,
    slides: [{ id: "s1", title: "Intro", source_pages: [], steps }],
    ...extra,
  };
}

export function withoutNotes(p: Record<string, unknown>): Record<string, unknown> {
  const { teacher_notes: _omit, ...rest } = p;
  void _omit;
  return rest;
}
