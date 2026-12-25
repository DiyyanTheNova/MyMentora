// ---- Path: /packages/shared/src/fixtures/demos/math.ts ----
import { SCHEMA_VERSION } from "../../constants";
import type { DemoLessonEntry } from "./types";

export const MATH_DEMOS: readonly DemoLessonEntry[] = [
  {
    meta: {
      slug: "fractions-adding",
      title: "1/2 + 1/4 = ?",
      titleBn: "১/২ + ১/৪ = ?",
      subject: "Math",
      subjectBn: "গণিত",
      category: "math",
      mode: "topic_explainer",
      language: "en",
      thumbnailPath: "/demos/fractions-adding.svg",
      estimatedMinutes: 3,
      highlightTag: "Fractions",
      highlightTagBn: "ভগ্নাংশ",
    },
    summary: "Adding unlike fractions by splitting 1/2 into 2/4 so both pieces share the same size.",
    finalAnswer: "3/4",
    protocol: {
      schema_version: SCHEMA_VERSION,
      lesson_id: "10000000-0000-4000-8000-000000000001",
      mode: "topic_explainer",
      language: "en",
      title: "1/2 + 1/4 = ?",
      source: { kind: "prompt" },
      slides: [
        {
          id: "m1_s1",
          title: "Compare the piece sizes",
          source_pages: [],
          steps: [
            {
              id: "m1_s1_t1",
              speech_text: "We want to add one half and one quarter, but the pieces are different sizes.",
              canvas_actions: [
                { id: "m1_a1", type: "write_text", at: 0, text: "Adding 1/2 + 1/4", style: "heading", highlight: true },
                {
                  id: "m1_a2",
                  type: "draw_fraction_model",
                  at: 0.35,
                  title: "Two different denominators",
                  shape: "bar",
                  models: [
                    { id: "half_raw", numerator: 1, denominator: 2, label: "1/2", ink: "coral" },
                    { id: "quarter_raw", numerator: 1, denominator: 4, label: "1/4", ink: "emerald" },
                  ],
                },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "m1_s2",
          title: "Re-cut into equal quarters",
          source_pages: [],
          steps: [
            {
              id: "m1_s2_t1",
              speech_text: "Cut the half into two equal quarters so both bars share denominator four.",
              canvas_actions: [
                {
                  id: "m1_a3",
                  type: "draw_fraction_model",
                  at: 0.05,
                  title: "1/2 becomes 2/4",
                  shape: "bar",
                  models: [
                    { id: "half_cut", numerator: 1, denominator: 2, recut_denominator: 4, label: "2/4", ink: "coral" },
                    { id: "quarter_keep", numerator: 1, denominator: 4, label: "1/4", ink: "emerald" },
                  ],
                },
                {
                  id: "m1_a4",
                  type: "draw_flowchart",
                  at: 0.5,
                  direction: "LR",
                  nodes: [
                    { id: "n_find", label: "Common denom: 4", kind: "start_end" },
                    { id: "n_add", label: "Add tops: 2 + 1", kind: "process" },
                    { id: "n_done", label: "Result: 3/4", kind: "start_end" },
                  ],
                  edges: [
                    { from: "n_find", to: "n_add" },
                    { from: "n_add", to: "n_done" },
                  ],
                },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "m1_s3",
          title: "Combine and check yourself",
          source_pages: [],
          steps: [
            {
              id: "m1_s3_t1",
              speech_text: "Two quarters plus one quarter gives three quarters. Try a quick check below.",
              canvas_actions: [
                { id: "m1_a5", type: "render_latex", at: 0, latex: "\\frac{1}{2} + \\frac{1}{4} = \\frac{2}{4} + \\frac{1}{4} = \\frac{3}{4}", display: true, style: "final_answer", highlight: true },
                {
                  id: "m1_a6",
                  type: "check_for_understanding",
                  at: 0.55,
                  prompt: "What is 1/2 + 1/8?",
                  response_kind: "choice",
                  choices: [
                    { id: "a", text: "2/10" },
                    { id: "b", text: "5/8" },
                    { id: "c", text: "3/8" },
                  ],
                },
              ],
              wait_for_student: true,
            },
          ],
        },
      ],
    },
  },
  {
    meta: {
      slug: "algebra-balance",
      title: "x + 5 = 12",
      titleBn: "x + ৫ = ১২",
      subject: "Algebra",
      subjectBn: "বীজগণিত",
      category: "math",
      mode: "socratic_helper",
      language: "en",
      thumbnailPath: "/demos/balance-scale.svg",
      estimatedMinutes: 3,
      highlightTag: "Equations",
      highlightTagBn: "সমীকরণ",
    },
    summary: "Solving linear equations by keeping both sides of a balance scale equal.",
    finalAnswer: "x = 7",
    protocol: {
      schema_version: SCHEMA_VERSION,
      lesson_id: "10000000-0000-4000-8000-000000000002",
      mode: "socratic_helper",
      language: "en",
      title: "x + 5 = 12",
      source: { kind: "prompt" },
      slides: [
        {
          id: "m2_s1",
          title: "Picture a balanced scale",
          source_pages: [],
          illustration: {
            subject: "Balance scale representing x + 5 = 12",
            src: "/demos/balance-scale.svg",
            caption: "Whatever we take from one pan, we take from the other.",
          },
          steps: [
            {
              id: "m2_s1_t1",
              speech_text: "Think of x plus five equals twelve like a level balance scale.",
              canvas_actions: [
                { id: "m2_a1", type: "write_text", at: 0, text: "Goal: isolate x", style: "heading", highlight: true },
                { id: "m2_a2", type: "render_latex", at: 0.4, latex: "x + 5 = 12", display: true, style: "problem_setup", highlight: false },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "m2_s2",
          title: "Undo the shift on the number line",
          source_pages: [],
          steps: [
            {
              id: "m2_s2_t1",
              speech_text: "Adding five moves right five units. Which jump brings us back to x?",
              canvas_actions: [
                {
                  id: "m2_a3",
                  type: "draw_vector_diagram",
                  at: 0.05,
                  title: "Number line undo jump",
                  space: { x_range: { min: 0, max: 14 }, y_range: { min: -2, max: 3 }, show_axes: true, aspect: "auto" },
                  vectors: [
                    { id: "v_plus", label: "+5", from: { x: 7, y: 1 }, to: { x: 12, y: 1 }, ink: "coral", line: "solid" },
                    { id: "v_minus", label: "-5", from: { x: 12, y: -0.6 }, to: { x: 7, y: -0.6 }, ink: "emerald", line: "dashed" },
                  ],
                  points: [{ id: "p_twelve", pos: { x: 12, y: 0 }, label: "12" }],
                  angles: [],
                },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "m2_s3",
          title: "Your turn to balance it",
          source_pages: [],
          steps: [
            {
              id: "m2_s3_t1",
              speech_text: "Take five away from both sides and tell me what x equals.",
              canvas_actions: [
                { id: "m2_a4", type: "render_latex", at: 0, latex: "x + 5 - 5 = 12 - 5", display: true, style: "plain", highlight: false },
                {
                  id: "m2_a5",
                  type: "check_for_understanding",
                  at: 0.5,
                  prompt: "After subtracting 5 from both sides, what value is left for x?",
                  response_kind: "free_text",
                },
              ],
              wait_for_student: true,
            },
          ],
        },
      ],
    },
  },
  {
    meta: {
      slug: "geometry-triangle-area",
      title: "Area of a Triangle (1/2 bh)",
      titleBn: "ত্রিভুজের ক্ষেত্রফল (১/২ bh)",
      subject: "Geometry",
      subjectBn: "জ্যামিতি",
      category: "math",
      mode: "exam_prep",
      language: "en",
      thumbnailPath: "/demos/geometry-triangle-area.svg",
      estimatedMinutes: 4,
      highlightTag: "Exam Prep",
      highlightTagBn: "পরীক্ষা প্রস্তুতি",
    },
    summary: "Using perpendicular height rather than slant side in the triangle area formula.",
    finalAnswer: "Area = (1/2) * b * h = 15 sq units",
    protocol: {
      schema_version: SCHEMA_VERSION,
      lesson_id: "10000000-0000-4000-8000-000000000003",
      mode: "exam_prep",
      language: "en",
      title: "Area of a Triangle (1/2 bh)",
      source: { kind: "prompt" },
      slides: [
        {
          id: "m3_s1",
          title: "Base and perpendicular height",
          source_pages: [],
          steps: [
            {
              id: "m3_s1_t1",
              speech_text: "Every triangle is half a rectangle with the same base and straight height.",
              canvas_actions: [
                {
                  id: "m3_a1",
                  type: "draw_geometry",
                  at: 0.05,
                  title: "Right triangle (b = 6, h = 5)",
                  space: { x_range: { min: 0, max: 8 }, y_range: { min: 0, max: 6 } },
                  points: [
                    { id: "pt_a", pos: { x: 1, y: 1 }, label: "A" },
                    { id: "pt_b", pos: { x: 7, y: 1 }, label: "B" },
                    { id: "pt_c", pos: { x: 1, y: 5 }, label: "C" },
                  ],
                  segments: [
                    { id: "seg_ab", from: "pt_a", to: "pt_b", label: "b = 6", line: "solid", ink: "charcoal" },
                    { id: "seg_ac", from: "pt_a", to: "pt_c", label: "h = 5", line: "dashed", ink: "emerald" },
                    { id: "seg_bc", from: "pt_b", to: "pt_c", label: "slant", line: "solid", ink: "coral" },
                  ],
                  right_angles: [{ at: "pt_a", between: ["pt_b", "pt_c"] }],
                },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "m3_s2",
          title: "Formula and classic exam trap",
          source_pages: [],
          steps: [
            {
              id: "m3_s2_t1",
              speech_text: "Multiply one half by base times height. Never multiply by the slanted edge.",
              canvas_actions: [
                { id: "m3_a2", type: "render_latex", at: 0, latex: "A = \\frac{1}{2} b h = \\frac{1}{2}(6)(5) = 15", display: true, style: "final_answer", highlight: true },
                { id: "m3_a3", type: "write_text", at: 0.45, text: "Always use the perpendicular height at 90 degrees, never the slanted side.", style: "exam_trap", highlight: false },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "m3_s3",
          title: "Quick exam check",
          source_pages: [],
          steps: [
            {
              id: "m3_s3_t1",
              speech_text: "Let us test your understanding with two short exam-style questions.",
              canvas_actions: [
                {
                  id: "m3_a4",
                  type: "diagnostic_quiz",
                  at: 0.1,
                  intro: "Two quick triangle area checks:",
                  questions: [
                    {
                      id: "m3_q1",
                      prompt: "A triangle has base 8 cm and perpendicular height 5 cm. What is its area?",
                      choices: [
                        { id: "a", text: "40 sq cm" },
                        { id: "b", text: "20 sq cm" },
                        { id: "c", text: "13 sq cm" },
                      ],
                      correct_choice_id: "b",
                      explanation: "(1/2) * 8 * 5 = 20 sq cm.",
                      trap_tag: "Forgot the 1/2",
                    },
                    {
                      id: "m3_q2",
                      prompt: "Which measurement MUST be paired with the base?",
                      choices: [
                        { id: "a", text: "Perpendicular height" },
                        { id: "b", text: "Longest slanted side" },
                        { id: "c", text: "Perimeter" },
                      ],
                      correct_choice_id: "a",
                      explanation: "Height must meet the base at a 90-degree right angle.",
                      trap_tag: "Slant side trap",
                    },
                  ],
                },
              ],
              wait_for_student: true,
            },
          ],
        },
      ],
    },
  },
  {
    meta: {
      slug: "calculus-sin-derivative",
      title: "Derivative of sin(x)",
      titleBn: "sin(x)-এর অন্তরজ",
      subject: "Calculus",
      subjectBn: "ক্যালকুলাস",
      category: "math",
      mode: "topic_explainer",
      language: "en",
      thumbnailPath: "/demos/calculus-sin-derivative.svg",
      estimatedMinutes: 4,
      highlightTag: "Calculus",
      highlightTagBn: "ক্যালকুলাস",
    },
    summary: "Visualizing why the slope of sin(x) at every angle equals cos(x).",
    finalAnswer: "d/dx sin(x) = cos(x)",
    protocol: {
      schema_version: SCHEMA_VERSION,
      lesson_id: "10000000-0000-4000-8000-000000000004",
      mode: "topic_explainer",
      language: "en",
      title: "Derivative of sin(x)",
      source: { kind: "prompt" },
      slides: [
        {
          id: "m4_s1",
          title: "Watch the slope along sin(x)",
          source_pages: [],
          steps: [
            {
              id: "m4_s1_t1",
              speech_text: "A derivative measures slope. Notice how sin of x rises steepest at zero and flattens at pi over two.",
              canvas_actions: [
                {
                  id: "m4_a1",
                  type: "plot_function",
                  at: 0.05,
                  title: "sin(x) and its slope cos(x)",
                  functions: [
                    { expr: "sin(x)", label: "sin(x)", ink: "coral" },
                    { expr: "cos(x)", label: "cos(x)", ink: "emerald" },
                  ],
                  x_domain: { min: -6.3, max: 6.3 },
                  y_domain: { min: -1.4, max: 1.4 },
                  points: [
                    { x: 0, y: 1, label: "slope 1" },
                    { x: 1.57, y: 0, label: "slope 0" },
                  ],
                  show_grid: true,
                },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "m4_s2",
          title: "The exact limit rule",
          source_pages: [],
          steps: [
            {
              id: "m4_s2_t1",
              speech_text: "Whenever x is in radians, the derivative of sine x is simply cosine x.",
              canvas_actions: [
                { id: "m4_a2", type: "render_latex", at: 0, latex: "\\frac{d}{dx}\\sin(x) = \\cos(x)", display: true, style: "final_answer", highlight: true },
                { id: "m4_a3", type: "write_text", at: 0.45, text: "Check key points: peak of sin(x) has slope 0, matching cos(pi/2) = 0.", style: "handwritten_note", highlight: false },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "m4_s3",
          title: "Check yourself",
          source_pages: [],
          steps: [
            {
              id: "m4_s3_t1",
              speech_text: "What is the slope of the sine curve right at x equals pi?",
              canvas_actions: [
                {
                  id: "m4_a4",
                  type: "check_for_understanding",
                  at: 0.2,
                  prompt: "At x = pi, what is the derivative of sin(x)?",
                  response_kind: "choice",
                  choices: [
                    { id: "a", text: "0" },
                    { id: "b", text: "-1" },
                    { id: "c", text: "1" },
                  ],
                },
              ],
              wait_for_student: true,
            },
          ],
        },
      ],
    },
  },
  {
    meta: {
      slug: "calculus-quadratic-parabola",
      title: "Quadratic Roots & Parabola",
      titleBn: "দ্বিঘাত মূল ও প্যারাবোলা",
      subject: "Calculus",
      subjectBn: "ক্যালকুলাস",
      category: "math",
      mode: "exam_prep",
      language: "en",
      thumbnailPath: "/demos/calculus-quadratic-parabola.svg",
      estimatedMinutes: 4,
      highlightTag: "Parabola",
      highlightTagBn: "প্যারাবোলা",
    },
    summary: "Finding the roots and vertex of y = x^2 - 4x + 3 by factoring and graphing.",
    finalAnswer: "Roots x = 1, 3 and vertex (2, -1)",
    protocol: {
      schema_version: SCHEMA_VERSION,
      lesson_id: "10000000-0000-4000-8000-000000000005",
      mode: "exam_prep",
      language: "en",
      title: "Quadratic Roots & Parabola",
      source: { kind: "prompt" },
      slides: [
        {
          id: "m5_s1",
          title: "Plot the parabola",
          source_pages: [],
          steps: [
            {
              id: "m5_s1_t1",
              speech_text: "Here is y equals x squared minus four x plus three. Watch where it crosses the x-axis.",
              canvas_actions: [
                {
                  id: "m5_a1",
                  type: "plot_function",
                  at: 0.05,
                  title: "y = x^2 - 4x + 3",
                  functions: [{ expr: "x^2 - 4*x + 3", label: "x^2 - 4x + 3", ink: "coral" }],
                  x_domain: { min: -0.5, max: 4.5 },
                  y_domain: { min: -2, max: 4 },
                  points: [
                    { x: 1, y: 0, label: "(1, 0)" },
                    { x: 2, y: -1, label: "vertex" },
                    { x: 3, y: 0, label: "(3, 0)" },
                  ],
                  show_grid: true,
                },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "m5_s2",
          title: "Factor to find roots fast",
          source_pages: [],
          steps: [
            {
              id: "m5_s2_t1",
              speech_text: "Pick two numbers that multiply to plus three and add to minus four: minus one and minus three.",
              canvas_actions: [
                {
                  id: "m5_a2",
                  type: "draw_flowchart",
                  at: 0.05,
                  direction: "LR",
                  nodes: [
                    { id: "q_std", label: "x^2 - 4x + 3 = 0", kind: "start_end" },
                    { id: "q_fac", label: "(x - 1)(x - 3) = 0", kind: "process" },
                    { id: "q_rts", label: "x = 1 or x = 3", kind: "start_end" },
                  ],
                  edges: [
                    { from: "q_std", to: "q_fac" },
                    { from: "q_fac", to: "q_rts" },
                  ],
                },
                { id: "m5_a3", type: "render_latex", at: 0.55, latex: "x_v = \\frac{1 + 3}{2} = 2,\\; y_v = -1", display: true, style: "final_answer", highlight: true },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "m5_s3",
          title: "Exam trap quiz",
          source_pages: [],
          steps: [
            {
              id: "m5_s3_t1",
              speech_text: "Answer these two quick questions to lock in quadratic roots and vertices.",
              canvas_actions: [
                {
                  id: "m5_a4",
                  type: "diagnostic_quiz",
                  at: 0.1,
                  questions: [
                    {
                      id: "m5_q1",
                      prompt: "If (x - 1)(x - 3) = 0, what are the roots?",
                      choices: [
                        { id: "a", text: "x = -1 and x = -3" },
                        { id: "b", text: "x = 1 and x = 3" },
                        { id: "c", text: "x = 0 and x = 4" },
                      ],
                      correct_choice_id: "b",
                      explanation: "Set each factor to zero: x - 1 = 0 gives x = 1, x - 3 = 0 gives x = 3.",
                      trap_tag: "Sign flip trap",
                    },
                    {
                      id: "m5_q2",
                      prompt: "Where does the vertex lie horizontally?",
                      choices: [
                        { id: "a", text: "Midway between the roots (x = 2)" },
                        { id: "b", text: "Always at x = 0" },
                        { id: "c", text: "At the y-intercept" },
                      ],
                      correct_choice_id: "a",
                      explanation: "A parabola is symmetric, so the vertex is midway between x = 1 and x = 3.",
                    },
                  ],
                },
              ],
              wait_for_student: true,
            },
          ],
        },
      ],
    },
  },
];
