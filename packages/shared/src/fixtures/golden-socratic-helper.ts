// ---- Path: /packages/shared/src/fixtures/golden-socratic-helper.ts ----
import { SCHEMA_VERSION } from "../constants";
import type { PublicLessonProtocol } from "../schemas/lesson-protocol";

export const GOLDEN_SOCRATIC_HELPER: PublicLessonProtocol = {
  schema_version: SCHEMA_VERSION,
  lesson_id: "00000000-0000-4000-8000-000000000002",
  mode: "socratic_helper",
  language: "en",
  title: "Isolating x Step by Step",
  source: { kind: "prompt" },
  slides: [
    {
      id: "s1",
      title: "Keeping the Equation Balanced",
      source_pages: [],
      steps: [
        {
          id: "s1_t1",
          speech_text: "Here is our equation: x plus 5 equals 12. Look at what is keeping x company.",
          canvas_actions: [
            { id: "a1", at: 0.1, type: "write_text", text: "Solve for x", style: "heading", highlight: false },
            {
              id: "a2",
              at: 0.4,
              type: "render_latex",
              latex: "x + 5 = 12",
              display: true,
              style: "problem_setup",
              highlight: false,
            },
          ],
          wait_for_student: false,
        },
        {
          id: "s1_t2",
          speech_text: "Both sides balance like equal opposing pulls. To isolate x, which operation undoes adding 5?",
          canvas_actions: [
            {
              id: "a3",
              at: 0.15,
              type: "draw_vector_diagram",
              title: "Balance Shift",
              space: { x_range: { min: -6, max: 6 }, y_range: { min: -2, max: 2 }, show_axes: true, aspect: "equal" },
              vectors: [
                { id: "v1", label: "+5", from: { x: 0, y: 0 }, to: { x: 5, y: 0 }, ink: "coral", line: "solid" },
                { id: "v2", label: "undo", from: { x: 5, y: 0 }, to: { x: 0, y: 0 }, ink: "emerald", line: "dashed" },
              ],
              points: [],
              angles: [],
            },
            {
              id: "a4",
              at: 0.55,
              type: "check_for_understanding",
              prompt: "What operation undoes + 5 on both sides of the equation?",
              response_kind: "choice",
              choices: [
                { id: "a", text: "Subtract 5 from both sides" },
                { id: "b", text: "Add 5 to both sides" },
                { id: "c", text: "Multiply both sides by 5" },
              ],
            },
          ],
          wait_for_student: true,
        },
      ],
    },
    {
      id: "s2",
      title: "Checking on the Line y = x + 5",
      source_pages: [],
      steps: [
        {
          id: "s2_t1",
          speech_text: "On the graph of y equals x plus 5, find where the height reaches 12.",
          canvas_actions: [
            {
              id: "a5",
              at: 0.2,
              type: "plot_function",
              title: "Graph of y = x + 5",
              functions: [{ expr: "x + 5", label: "x + 5", ink: "coral" }],
              x_domain: { min: -2, max: 10 },
              y_domain: { min: 0, max: 16 },
              points: [{ x: 0, y: 5, label: "(0, 5)" }],
              show_grid: true,
            },
          ],
          wait_for_student: false,
        },
      ],
    },
  ],
};
