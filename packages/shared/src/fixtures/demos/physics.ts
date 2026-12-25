// ---- Path: /packages/shared/src/fixtures/demos/physics.ts ----
import { SCHEMA_VERSION } from "../../constants";
import type { DemoLessonEntry } from "./types";

export const PHYSICS_DEMOS: readonly DemoLessonEntry[] = [
  {
    meta: {
      slug: "physics-newtons-second-law",
      title: "Newton's 2nd Law (F = ma)",
      titleBn: "নিউটনের ২য় সূত্র (F = ma)",
      subject: "Physics",
      subjectBn: "পদার্থবিজ্ঞান",
      category: "physics",
      mode: "topic_explainer",
      language: "en",
      thumbnailPath: "/demos/force-block.svg",
      estimatedMinutes: 3,
      highlightTag: "Forces",
      highlightTagBn: "বল",
    },
    summary: "How net force and mass determine an object's acceleration: F_net = m * a.",
    finalAnswer: "a = F_net / m = 5 m/s^2",
    protocol: {
      schema_version: SCHEMA_VERSION,
      lesson_id: "10000000-0000-4000-8000-000000000006",
      mode: "topic_explainer",
      language: "en",
      title: "Newton's 2nd Law (F = ma)",
      source: { kind: "prompt" },
      slides: [
        {
          id: "p1_s1",
          title: "Push vs. friction on a block",
          source_pages: [],
          illustration: {
            subject: "Force diagram on a 4 kg block",
            src: "/demos/force-block.svg",
            caption: "Net force equals push minus friction.",
          },
          steps: [
            {
              id: "p1_s1_t1",
              speech_text: "A four kilogram block gets pushed right with twenty eight newtons while friction pulls left with eight.",
              canvas_actions: [
                { id: "p1_a1", type: "write_text", at: 0, text: "Find net force first, then divide by mass.", style: "heading", highlight: true },
                { id: "p1_a2", type: "render_latex", at: 0.4, latex: "F_{\\text{net}} = 28 - 8 = 20\\,\\text{N}", display: true, style: "plain", highlight: false },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "p1_s2",
          title: "Vector balance",
          source_pages: [],
          steps: [
            {
              id: "p1_s2_t1",
              speech_text: "Opposite arrows subtract, leaving a rightward net force of twenty newtons.",
              canvas_actions: [
                {
                  id: "p1_a3",
                  type: "draw_vector_diagram",
                  at: 0.05,
                  title: "Horizontal forces (N)",
                  space: { x_range: { min: -12, max: 32 }, y_range: { min: -3, max: 4 }, show_axes: true, aspect: "auto" },
                  vectors: [
                    { id: "v_push", label: "Push 28 N", from: { x: 0, y: 1.5 }, to: { x: 28, y: 1.5 }, ink: "emerald", line: "solid" },
                    { id: "v_fric", label: "Friction 8 N", from: { x: 0, y: 0 }, to: { x: -8, y: 0 }, ink: "coral", line: "solid" },
                    { id: "v_net", label: "Net 20 N", from: { x: 0, y: -1.5 }, to: { x: 20, y: -1.5 }, ink: "charcoal", line: "dashed" },
                  ],
                  points: [],
                  angles: [],
                },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "p1_s3",
          title: "Compute acceleration",
          source_pages: [],
          steps: [
            {
              id: "p1_s3_t1",
              speech_text: "Divide twenty newtons by four kilograms to get five meters per second squared.",
              canvas_actions: [
                { id: "p1_a4", type: "render_latex", at: 0, latex: "a = \\frac{F_{\\text{net}}}{m} = \\frac{20}{4} = 5\\,\\text{m/s}^2", display: true, style: "final_answer", highlight: true },
                {
                  id: "p1_a5",
                  type: "check_for_understanding",
                  at: 0.55,
                  prompt: "If you double the mass while keeping net force the same, acceleration becomes:",
                  response_kind: "choice",
                  choices: [
                    { id: "a", text: "Half as big" },
                    { id: "b", text: "Twice as big" },
                    { id: "c", text: "Unchanged" },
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
      slug: "physics-projectile-motion",
      title: "Projectile Motion Arc",
      titleBn: "প্রক্ষেপকের গতিপথ",
      subject: "Physics",
      subjectBn: "পদার্থবিজ্ঞান",
      category: "physics",
      mode: "exam_prep",
      language: "en",
      thumbnailPath: "/demos/projectile-arc.svg",
      estimatedMinutes: 4,
      highlightTag: "Kinematics",
      highlightTagBn: "গতিবিদ্যা",
    },
    summary: "Splitting launch velocity into constant horizontal motion and gravity-pulled vertical motion.",
    finalAnswer: "Peak vertical velocity vy = 0 while horizontal vx stays constant.",
    protocol: {
      schema_version: SCHEMA_VERSION,
      lesson_id: "10000000-0000-4000-8000-000000000007",
      mode: "exam_prep",
      language: "en",
      title: "Projectile Motion Arc",
      source: { kind: "prompt" },
      slides: [
        {
          id: "p2_s1",
          title: "Curved path in air",
          source_pages: [],
          illustration: {
            subject: "Projectile parabolic trajectory",
            src: "/demos/projectile-arc.svg",
            caption: "Horizontal speed stays steady while gravity pulls down.",
          },
          steps: [
            {
              id: "p2_s1_t1",
              speech_text: "A thrown ball follows a parabola because gravity only acts vertically downward.",
              canvas_actions: [
                {
                  id: "p2_a1",
                  type: "plot_function",
                  at: 0.1,
                  title: "Height y(x) = -0.25*x^2 + 2*x",
                  functions: [{ expr: "-0.25*x^2 + 2*x", label: "trajectory", ink: "coral" }],
                  x_domain: { min: 0, max: 8 },
                  y_domain: { min: 0, max: 5 },
                  points: [
                    { x: 0, y: 0, label: "launch" },
                    { x: 4, y: 4, label: "peak" },
                    { x: 8, y: 0, label: "land" },
                  ],
                  show_grid: true,
                },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "p2_s2",
          title: "Velocity components",
          source_pages: [],
          steps: [
            {
              id: "p2_s2_t1",
              speech_text: "At launch, split speed v into horizontal v x and vertical v y using cosine and sine.",
              canvas_actions: [
                {
                  id: "p2_a2",
                  type: "draw_vector_diagram",
                  at: 0.05,
                  title: "Launch velocity split",
                  space: { x_range: { min: -1, max: 6 }, y_range: { min: -1, max: 5 }, show_axes: true, aspect: "equal" },
                  vectors: [
                    { id: "v_tot", label: "v", from: { x: 0, y: 0 }, to: { x: 4, y: 3 }, ink: "charcoal", line: "solid" },
                    { id: "v_x", label: "vx", from: { x: 0, y: 0 }, to: { x: 4, y: 0 }, ink: "emerald", line: "dashed" },
                    { id: "v_y", label: "vy", from: { x: 4, y: 0 }, to: { x: 4, y: 3 }, ink: "coral", line: "dashed" },
                  ],
                  points: [],
                  angles: [{ between: ["v_tot", "v_x"], label: "theta" }],
                },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "p2_s3",
          title: "Exam trap quiz",
          source_pages: [],
          steps: [
            {
              id: "p2_s3_t1",
              speech_text: "Try these two classic projectile questions before your exam.",
              canvas_actions: [
                {
                  id: "p2_a3",
                  type: "diagnostic_quiz",
                  at: 0.1,
                  questions: [
                    {
                      id: "p2_q1",
                      prompt: "At the highest point of the arc, what is the vertical velocity vy?",
                      choices: [
                        { id: "a", text: "0 m/s" },
                        { id: "b", text: "9.8 m/s" },
                        { id: "c", text: "Maximum speed" },
                      ],
                      correct_choice_id: "a",
                      explanation: "Vertical velocity pauses at 0 m/s just before reversing direction.",
                    },
                    {
                      id: "p2_q2",
                      prompt: "At the peak, what is the acceleration (ignoring air drag)?",
                      choices: [
                        { id: "a", text: "0 m/s^2" },
                        { id: "b", text: "9.8 m/s^2 downward" },
                        { id: "c", text: "9.8 m/s^2 upward" },
                      ],
                      correct_choice_id: "b",
                      explanation: "Gravity never turns off; acceleration stays g downward everywhere.",
                      trap_tag: "Peak acceleration trap",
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
      slug: "physics-ohms-law",
      title: "Ohm's Law & Series Circuits",
      titleBn: "ওহমের সূত্র ও শ্রেণি বর্তনী",
      subject: "Physics",
      subjectBn: "পদার্থবিজ্ঞান",
      category: "physics",
      mode: "topic_explainer",
      language: "en",
      thumbnailPath: "/demos/series-circuit.svg",
      estimatedMinutes: 3,
      highlightTag: "Circuits",
      highlightTagBn: "বর্তনী",
    },
    summary: "Adding series resistors and applying V = I * R to compute current.",
    finalAnswer: "R_total = 6 ohm, I = 12 V / 6 ohm = 2 A",
    protocol: {
      schema_version: SCHEMA_VERSION,
      lesson_id: "10000000-0000-4000-8000-000000000008",
      mode: "topic_explainer",
      language: "en",
      title: "Ohm's Law & Series Circuits",
      source: { kind: "prompt" },
      slides: [
        {
          id: "p3_s1",
          title: "One loop, same current",
          source_pages: [],
          illustration: {
            subject: "Series circuit with 12V battery and two resistors",
            src: "/demos/series-circuit.svg",
            caption: "In a series loop, the same current passes through every resistor.",
          },
          steps: [
            {
              id: "p3_s1_t1",
              speech_text: "A twelve volt battery drives current through a two ohm and four ohm resistor connected in series.",
              canvas_actions: [
                { id: "p3_a1", type: "write_text", at: 0, text: "Step 1: Add series resistances together.", style: "heading", highlight: true },
                { id: "p3_a2", type: "render_latex", at: 0.4, latex: "R_{\\text{total}} = R_1 + R_2 = 2 + 4 = 6\\,\\Omega", display: true, style: "plain", highlight: false },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "p3_s2",
          title: "Solve for current with V = IR",
          source_pages: [],
          steps: [
            {
              id: "p3_s2_t1",
              speech_text: "Rearrange V equals I times R to divide voltage by total resistance.",
              canvas_actions: [
                { id: "p3_a3", type: "render_latex", at: 0, latex: "I = \\frac{V}{R_{\\text{total}}} = \\frac{12\\,\\text{V}}{6\\,\\Omega} = 2\\,\\text{A}", display: true, style: "final_answer", highlight: true },
              ],
              wait_for_student: false,
            },
          ],
        },
        {
          id: "p3_s3",
          title: "Quick check",
          source_pages: [],
          steps: [
            {
              id: "p3_s3_t1",
              speech_text: "Now find the voltage drop across the four ohm resistor alone.",
              canvas_actions: [
                {
                  id: "p3_a4",
                  type: "check_for_understanding",
                  at: 0.25,
                  prompt: "With I = 2 A flowing through R2 = 4 ohm, what is V2?",
                  response_kind: "choice",
                  choices: [
                    { id: "a", text: "2 V" },
                    { id: "b", text: "6 V" },
                    { id: "c", text: "8 V" },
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
