// ---- Path: /apps/api/test/socratic-leak.test.ts ----
import { describe, expect, it } from "vitest";
import type { TeacherNotes } from "@tutor/shared";
import {
  containsFinalAnswer,
  sanitizeSocraticTeacherNotes,
  stepLeaksFinalAnswer,
} from "../src/services/ai/socratic";

describe("Socratic final-answer leak guard (§4.7)", () => {
  it("detects ASCII, Bangla digits, unicode minus, and full-width variants", () => {
    expect(containsFinalAnswer("So the value is x = 42 here.", "x = 42")).toBe(true);
    expect(containsFinalAnswer("তাহলে উত্তর হলো x = ৪২।", "x = 42")).toBe(true);
    expect(containsFinalAnswer("Result equals −15", "-15")).toBe(true);
    expect(containsFinalAnswer("Result equals ｘ ＝ ４２", "x = 42")).toBe(true);
    expect(containsFinalAnswer("What operation undoes + 5?", "7")).toBe(false);
    expect(containsFinalAnswer("Step 17 asks about slope.", "7")).toBe(false);
  });

  it("flags leaks in speech_text or canvas_actions and scrubs board_summary", () => {
    const leaked = stepLeaksFinalAnswer(
      {
        speech_text: "Let us write down the result.",
        canvas_actions: [
          {
            id: "a1",
            type: "render_latex",
            latex: "x = 7",
            display: true,
            style: "final_answer",
            highlight: true,
          },
        ],
      },
      "x = 7",
    );
    expect(leaked).toBe(true);

    const notes: TeacherNotes = {
      core_objective: "Isolate variable x using inverse operations.",
      board_summary: "Slide 1 shows x + 5 = 12 and arrives at x = 7.",
      worked_solution: {
        steps: [{ n: 1, explanation: "Subtract 5", result: "x = 7" }],
        final_answer: "x = 7",
        verification: { method: "back_substitution", passed: true, notes: "ok" },
      },
      likely_misconceptions: [],
      exam_traps: [],
      source_pages_used: [],
    };

    const cleanNotes = sanitizeSocraticTeacherNotes(notes);
    expect(containsFinalAnswer(cleanNotes.board_summary, "x = 7")).toBe(false);
  });
});
