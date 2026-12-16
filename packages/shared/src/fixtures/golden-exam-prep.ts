// ---- Path: /packages/shared/src/fixtures/golden-exam-prep.ts ----
import { SCHEMA_VERSION } from "../constants";
import type { PublicLessonProtocol } from "../schemas/lesson-protocol";

export const GOLDEN_EXAM_PREP: PublicLessonProtocol = {
  schema_version: SCHEMA_VERSION,
  lesson_id: "00000000-0000-4000-8000-000000000003",
  mode: "exam_prep",
  language: "en",
  title: "Right Triangle Area & Classic Exam Traps",
  source: { kind: "prompt" },
  slides: [
    {
      id: "s1",
      title: "Triangle Setup & Common Trap",
      source_pages: [],
      steps: [
        {
          id: "s1_t1",
          speech_text: "Consider right triangle ABC with perpendicular legs 6 and 4.",
          canvas_actions: [
            {
              id: "a1",
              at: 0.15,
              type: "draw_geometry",
              title: "Right Triangle ABC",
              space: { x_range: { min: 0, max: 8 }, y_range: { min: 0, max: 6 } },
              points: [
                { id: "pa", pos: { x: 1, y: 1 }, label: "A" },
                { id: "pb", pos: { x: 7, y: 1 }, label: "B" },
                { id: "pc", pos: { x: 1, y: 5 }, label: "C" },
              ],
              segments: [
                { id: "sab", from: "pa", to: "pb", label: "b = 6", line: "solid", ink: "charcoal" },
                { id: "sac", from: "pa", to: "pc", label: "h = 4", line: "solid", ink: "coral" },
                { id: "sbc", from: "pb", to: "pc", line: "dashed", ink: "emerald" },
              ],
              right_angles: [{ at: "pa", between: ["pb", "pc"] }],
            },
          ],
          wait_for_student: false,
        },
        {
          id: "s1_t2",
          speech_text: "Avoid the rectangle trap: always multiply base times height by one-half.",
          canvas_actions: [
            {
              id: "a2",
              at: 0.15,
              type: "write_text",
              text: "Exam Trap: Never forget the 1/2 factor!",
              style: "exam_trap",
              highlight: true,
            },
            {
              id: "a3",
              at: 0.5,
              type: "render_latex",
              latex: "A = \\frac{1}{2}bh = \\frac{1}{2}(6)(4) = 12",
              display: true,
              style: "final_answer",
              highlight: true,
            },
          ],
          wait_for_student: false,
        },
      ],
    },
    {
      id: "s2",
      title: "Quick Check Sequence & Diagnostic Quiz",
      source_pages: [],
      steps: [
        {
          id: "s2_t1",
          speech_text: "Follow this two-step check before computing area on an exam.",
          canvas_actions: [
            {
              id: "a4",
              at: 0.2,
              type: "draw_timeline",
              orientation: "horizontal",
              events: [
                { id: "e1", label: "Mark 90 deg corner", date_label: "Step 1", emphasis: true },
                { id: "e2", label: "Multiply legs & halve", date_label: "Step 2", emphasis: false },
              ],
            },
          ],
          wait_for_student: false,
        },
        {
          id: "s2_t2",
          speech_text: "Now answer these two quick exam-style questions.",
          canvas_actions: [
            {
              id: "a5",
              at: 0.2,
              type: "diagnostic_quiz",
              intro: "Verify right-triangle area fundamentals",
              questions: [
                {
                  id: "q1",
                  prompt: "What is the area of a right triangle with legs 6 and 4?",
                  choices: [
                    { id: "a", text: "12" },
                    { id: "b", text: "24" },
                    { id: "c", text: "10" },
                  ],
                  correct_choice_id: "a",
                  explanation: "Area = (1/2) * 6 * 4 = 12.",
                  trap_tag: "missing_half",
                },
                {
                  id: "q2",
                  prompt: "Which two sides do you multiply for right triangle area?",
                  choices: [
                    { id: "a", text: "The two perpendicular legs" },
                    { id: "b", text: "Hypotenuse and perimeter" },
                    { id: "c", text: "Any two sides" },
                  ],
                  correct_choice_id: "a",
                  explanation: "Base and height must meet at 90 degrees.",
                  trap_tag: "wrong_height",
                },
              ],
            },
          ],
          wait_for_student: true,
        },
      ],
    },
  ],
};
