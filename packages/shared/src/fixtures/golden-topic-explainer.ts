// ---- Path: /packages/shared/src/fixtures/golden-topic-explainer.ts ----
import { SCHEMA_VERSION } from "../constants";
import type { PublicLessonProtocol } from "../schemas/lesson-protocol";

export const GOLDEN_TOPIC_EXPLAINER: PublicLessonProtocol = {
  schema_version: SCHEMA_VERSION,
  lesson_id: "00000000-0000-4000-8000-000000000001",
  mode: "topic_explainer",
  language: "en",
  title: "Adding Fractions with Unlike Denominators",
  source: { kind: "prompt" },
  slides: [
    {
      id: "s1",
      title: "Why Pieces Must Match",
      source_pages: [],
      steps: [
        {
          id: "s1_t1",
          speech_text: "Suppose we want to add one-half and one-fourth.",
          canvas_actions: [
            { id: "a1", at: 0.1, type: "write_text", text: "Add: 1/2 + 1/4", style: "heading", highlight: false },
            {
              id: "a2",
              at: 0.45,
              type: "render_latex",
              latex: "\\frac{1}{2} + \\frac{1}{4}",
              display: true,
              style: "problem_setup",
              highlight: false,
            },
          ],
          wait_for_student: false,
        },
        {
          id: "s1_t2",
          speech_text: "First check if the denominators match, then convert to equal pieces before adding.",
          canvas_actions: [
            {
              id: "a3",
              at: 0.2,
              type: "draw_flowchart",
              direction: "LR",
              nodes: [
                { id: "n1", label: "Check denominators", kind: "decision" },
                { id: "n2", label: "Use LCD = 4", kind: "process" },
                { id: "n3", label: "Add numerators", kind: "start_end" },
              ],
              edges: [
                { from: "n1", to: "n2", label: "Different" },
                { from: "n2", to: "n3" },
              ],
            },
          ],
          wait_for_student: false,
        },
      ],
    },
    {
      id: "s2",
      title: "Equivalent Fourths & Sum",
      source_pages: [],
      steps: [
        {
          id: "s2_t1",
          speech_text: "Cut the half bar into four equal parts so 1/2 becomes 2/4.",
          canvas_actions: [
            {
              id: "a4",
              at: 0.15,
              type: "draw_fraction_model",
              title: "Re-cut 1/2 into fourths",
              shape: "bar",
              models: [
                { id: "m1", numerator: 1, denominator: 2, recut_denominator: 4, label: "1/2 = 2/4", ink: "coral" },
                { id: "m2", numerator: 1, denominator: 4, label: "1/4", ink: "emerald" },
              ],
            },
          ],
          wait_for_student: false,
        },
        {
          id: "s2_t2",
          speech_text: "Now two fourths plus one fourth gives three fourths.",
          canvas_actions: [
            {
              id: "a5",
              at: 0.15,
              type: "render_latex",
              latex: "\\frac{2}{4} + \\frac{1}{4} = \\frac{3}{4}",
              display: true,
              style: "final_answer",
              highlight: true,
            },
            {
              id: "a6",
              at: 0.55,
              type: "annotate_target",
              target_id: "a5",
              kind: "circle",
              note: "Keep denominator 4",
            },
          ],
          wait_for_student: false,
        },
      ],
    },
  ],
};
