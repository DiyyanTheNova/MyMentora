// ---- Path: /packages/shared/src/fixtures/samples.ts ----
import type { Mode } from "../schemas/common";

export interface SampleQuestion {
  id: string;
  label: string;
  mode: Mode;
  prompt: string;
}

export const SAMPLE_LESSONS: readonly SampleQuestion[] = [
  {
    id: "fractions",
    label: "1/2 + 1/4",
    mode: "topic_explainer",
    prompt: "Explain how to add 1/2 + 1/4 visually.",
  },
  {
    id: "linear_eq",
    label: "x + 5 = 12",
    mode: "socratic_helper",
    prompt: "Guide me through solving x + 5 = 12.",
  },
  {
    id: "sky_scatter",
    label: "Why is the sky blue?",
    mode: "topic_explainer",
    prompt: "Explain why the sky looks blue using light scattering.",
  },
  {
    id: "right_triangle",
    label: "Right triangle area",
    mode: "exam_prep",
    prompt: "Quiz me on right triangle area and common exam traps.",
  },
] as const;
